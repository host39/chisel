//! Corrections are proposals in the browser until explicitly accepted.
//! A new layout starts a fresh camera lineage. The source reading stays intact.
use axum::{Extension, Json, extract::State};
use chisel_contracts::{
    DetailsResponse, ErrorResponse, LayoutDto, OptionResponse, PlanCorrection, PlanDecision,
};
use chisel_core::{DesignRepository, DomainError, DomainResult, PlanReview, Purpose, Snapshot};
use chisel_middleware::{HttpError, JsonBody, PathParams, UserId};
use serde_json::json;
use utoipa_axum::{router::OpenApiRouter, routes};

use crate::{
    config::AppState,
    helpers::provider,
    routes::{
        designs::{READ_PLAN, Saved, model, reading, saved},
        preview::lookup,
        projects::service,
    },
};

pub fn router() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(correct))
        .routes(routes!(confirm))
}

/// One for every note a plan can have, 60 rooms, 20 questions and the scale, and some to spare.
const MAX_ANSWERS: usize = 100;

fn evidence(snapshot: &Snapshot, answers: Vec<String>) -> DomainResult<PlanReview> {
    if snapshot.parent.is_some() || !snapshot.design.changes.is_empty() {
        return Err(DomainError::validation(
            "Choose the original floor plan before correcting it.",
        ));
    }
    let previous = snapshot.design.review.as_ref();
    let mut review = PlanReview {
        photo: previous.and_then(|r| r.photo.clone()),
        original: Some(snapshot.id.to_string()),
        answers: previous.map(|r| r.answers.clone()).unwrap_or_default(),
    };
    review.answers.extend(answers);
    if review.answers.len() > MAX_ANSWERS
        || review
            .answers
            .iter()
            .any(|a| a.trim().is_empty() || a.chars().count() > 1000 || a.contains('\0'))
    {
        return Err(DomainError::validation(
            "Use up to 100 answers of 1 to 1,000 characters each.",
        ));
    }
    Ok(review)
}

#[utoipa::path(
    post,path="/projects/{id}/options/{option}/correct-plan",tag="design",
    params(("id"=String,Path),("option"=String,Path)),request_body=PlanCorrection,
    responses((status=200,body=DetailsResponse<LayoutDto>),(status=404,body=ErrorResponse),(status=422,body=ErrorResponse))
)]
async fn correct(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams((id, option)): PathParams<(String, String)>,
    JsonBody(input): JsonBody<PlanCorrection>,
) -> Result<Json<DetailsResponse<LayoutDto>>, HttpError> {
    let snapshot = lookup(&state, &user, &id, &option).await?;
    if input.answers.is_empty() {
        return Err(DomainError::validation("Answer a question or describe a correction.").into());
    }
    let review = evidence(&snapshot, input.answers)?;
    let config = state.config.clone();
    let projects = service(state, user)?;
    // The chosen role is explicit. Never switch recipients on failure or
    // attach a new upload just because it has replaced the original plan.
    let (connection, bytes) = match input.role.as_str() {
        "vision" => {
            let connection = config.ai.vision.as_ref().ok_or_else(|| {
                DomainError::business_rule("Plan reading is unavailable.", "VISION_DISABLED")
            })?;
            let photo = review
                .photo
                .as_deref()
                .ok_or_else(|| DomainError::validation("Choose a plan read from an image."))?;
            if !projects
                .photos(&id)
                .await?
                .iter()
                .any(|f| f.id.to_string() == photo && f.purpose == Purpose::Plan)
            {
                return Err(DomainError::not_found("Floor plan", photo).into());
            }
            (connection, Some(projects.content(&id, photo).await?))
        }
        "chat" => (
            config.ai.chat.as_ref().ok_or_else(|| {
                DomainError::business_rule("Plan correction is unavailable.", "CHAT_DISABLED")
            })?,
            None,
        ),
        _ => return Err(DomainError::validation("Choose chat or vision.").into()),
    };
    let context = json!({"layout":snapshot.design.layout,"answers":review.answers});
    let prompt = format!(
        "{READ_PLAN}\nCorrect this layout using the answers as evidence. Later corrections override earlier answers. Preserve unrelated rooms, coordinates, names and openings. Keep the estimated flag unless dimensions resolve the scale. Ask only remaining material questions. Return the complete layout.\n{context}"
    );
    let reply = provider::complete(connection, &prompt, bytes.as_deref()).await?;
    Ok(Json(DetailsResponse {
        data: reading(&reply)?,
    }))
}

#[utoipa::path(
    post,path="/projects/{id}/options/{option}/confirm-plan",tag="design",
    params(("id"=String,Path),("option"=String,Path)),request_body=PlanDecision,
    responses((status=201,body=DetailsResponse<OptionResponse>),(status=404,body=ErrorResponse),(status=422,body=ErrorResponse))
)]
async fn confirm(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams((id, option)): PathParams<(String, String)>,
    JsonBody(input): JsonBody<PlanDecision>,
) -> Result<Saved, HttpError> {
    let snapshot = lookup(&state, &user, &id, &option).await?;
    if input.layout.is_some() == input.answers.is_empty() {
        return Err(DomainError::validation(
            "Confirm the original reading or include the correction and its answers.",
        )
        .into());
    }
    let review = evidence(&snapshot, input.answers)?;
    let (mut design, summary) = match input.layout {
        Some(layout) => (
            model(layout, &snapshot.design.source),
            "Corrected floor plan",
        ),
        None => (snapshot.design, "Accepted floor plan assumptions"),
    };
    design.layout.validate()?;
    design.review = Some(review);
    let projects = service(state, user)?;
    let home = projects.get(&id).await?;
    Ok(saved(
        projects
            .0
            .save_design(home.id(), None, summary, &design)
            .await?,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        Router,
        body::Body,
        http::{Request, StatusCode},
        routing::post,
    };
    use chisel_contracts::Recipient;
    use chisel_core::{BoxError, ProjectService};
    use chisel_database::{DbConfig, Env, create_pool, repositories::SqlxProjects};
    use serde_json::Value;
    use tokio::net::TcpListener;

    use crate::{
        config::ai::{Connection, Protocol},
        helpers::testing::{TestResponse, app_with, config, send},
    };

    fn plan(name: &str) -> Value {
        json!({"rooms":[{"name":name,"x":0,"y":0,"width":4300,"depth":3400,"confidence":45,"openings":[]}],"questions":["Check the room name"],"estimated":true})
    }

    async fn submit(app: &Router, path: &str, payload: Value) -> TestResponse {
        let request = Request::post(path)
            .header("content-type", "application/json")
            .body(Body::from(payload.to_string()))
            .unwrap();
        send(app.clone(), request).await
    }

    async fn mock(Json(body): Json<Value>) -> Json<Value> {
        let parts = body["messages"][0]["content"].as_array().unwrap();
        let text = parts[0]["text"].as_str().unwrap();
        assert!(text.contains("North room is a study"));
        assert!(text.contains("Keep the door"));
        assert!(!text.contains("Private notes"));
        if body["model"] == "vision" {
            assert_eq!(parts.len(), 2);
            assert_eq!(parts[1]["image_url"]["url"], "data:image/jpeg;base64,AQID");
        } else {
            assert_eq!(parts.len(), 1);
        }
        Json(json!({"choices":[{"message":{"content":plan("Study").to_string()}}]}))
    }

    #[tokio::test]
    #[ignore = "requires isolated migrated Postgres"]
    async fn accepts_separately_and_never_substitutes_a_replacement_image() -> Result<(), BoxError>
    {
        let db = DbConfig::parse(&Env::load())?;
        let pool = create_pool(&db);
        let projects = ProjectService(SqlxProjects::for_caller(pool, "dev-user")?);
        let home = projects.create("Review plan", "Private notes").await?;
        let id = home.id().to_string();
        let source = projects
            .attach(&id, Purpose::Plan, vec![1, 2, 3])
            .await?
            .id
            .to_string();
        let mut design = model(serde_json::from_value(plan("Unknown"))?, "vision");
        design.review = Some(PlanReview {
            photo: Some(source.clone()),
            original: None,
            answers: vec![],
        });
        let base = projects
            .0
            .save_design(home.id(), None, "Plan", &design)
            .await?;
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let connection = |role: &str| Connection {
            recipient: Recipient {
                provider: "mock".into(),
                model: role.into(),
            },
            api_key: None,
            protocol: Protocol::OpenaiChat,
            endpoint: format!("http://{}/review", listener.local_addr().unwrap())
                .parse()
                .unwrap(),
        };
        let mut conf = config();
        conf.db = db;
        conf.ai.vision = Some(connection("vision"));
        conf.ai.chat = Some(connection("chat"));
        let app = app_with(conf, None);
        let router = Router::new().route("/review", post(mock));
        let task = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
        let root = format!("/projects/{id}/options/{}", base.id);
        let correct = format!("{root}/correct-plan");
        let confirm = format!("{root}/confirm-plan");
        let answers = json!(["North room is a study", "Keep the door"]);
        let request = json!({"role":"vision","answers":answers});
        let preview = submit(&app, &correct, request.clone()).await;
        assert_eq!(preview.status, StatusCode::OK, "{}", preview.body);
        assert_eq!(preview.body["data"]["rooms"][0]["name"], "Study");
        projects.remove(&id, &source).await?;
        projects.attach(&id, Purpose::Plan, vec![4, 5, 6]).await?;
        assert_eq!(
            submit(&app, &correct, request).await.status,
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            submit(&app, &correct, json!({"role":"chat","answers":answers}))
                .await
                .status,
            StatusCode::OK
        );
        let mut bad = plan("Invalid");
        bad["rooms"][0]["width"] = json!(-1);
        assert_eq!(
            submit(&app, &confirm, json!({"layout":bad,"answers":answers}))
                .await
                .status,
            StatusCode::UNPROCESSABLE_ENTITY
        );
        assert_eq!(projects.0.designs(home.id()).await?.len(), 1);
        let result = submit(
            &app,
            &confirm,
            json!({"layout":preview.body["data"],"answers":answers}),
        )
        .await;
        assert_eq!(result.status, StatusCode::CREATED);
        assert_eq!(result.body["data"]["review"]["answers"], answers);
        assert_eq!(
            result.body["data"]["review"]["original"],
            base.id.to_string()
        );
        assert!(result.body["data"]["parent"].is_null());
        let saved = projects.0.designs(home.id()).await?;
        assert_eq!(saved.len(), 2);
        assert_eq!(saved[1].design.layout.rooms[0].name, "Unknown");
        assert!(saved[0].design.require_reviewed().is_ok());
        assert!(saved[1].design.require_reviewed().is_err());
        for (notes, status) in [(81, StatusCode::CREATED), (101, StatusCode::BAD_REQUEST)] {
            let answers = vec!["Keep it as read."; notes];
            let decision = json!({"layout":preview.body["data"],"answers":answers});
            assert_eq!(submit(&app, &confirm, decision).await.status, status);
        }
        projects.delete(&id).await?;
        task.abort();
        Ok(())
    }
}
