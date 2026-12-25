use axum::{
    Extension,
    extract::State,
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use chisel_contracts::ErrorResponse;
use chisel_core::{DomainError, Purpose};
use chisel_database::repositories::RoomView;
use chisel_middleware::{HttpError, PathParams, UserId};
use chisel_render::preview::SIDES;
use tokio::sync::Semaphore;
use utoipa_axum::{router::OpenApiRouter, routes};

use crate::{
    config::{AppState, ai::Connections},
    helpers::photographic::{Reference, View},
    routes::{preview::lookup, projects::service},
};

static JOBS: Semaphore = Semaphore::const_new(1);
type Camera = PathParams<(String, String, usize, String)>;

pub fn router() -> OpenApiRouter<AppState> {
    OpenApiRouter::new().routes(routes!(read, create))
}

fn picture(view: RoomView) -> Response {
    (
        [
            (header::CONTENT_TYPE, "image/png"),
            (header::CACHE_CONTROL, "private, no-store"),
        ],
        view.content,
    )
        .into_response()
}

/// Makes one photo at a time.
pub(super) async fn generate(ai: &Connections, view: View) -> Result<RoomView, HttpError> {
    let connection = ai.image.as_ref().ok_or_else(|| {
        DomainError::business_rule("Photographic previews are unavailable.", "IMAGE_DISABLED")
    })?;
    let _permit = JOBS.try_acquire().map_err(|_| {
        HttpError::status(
            StatusCode::TOO_MANY_REQUESTS,
            "Photo generation is busy. Try again.",
            "PHOTO_BUSY",
        )
    })?;
    Ok(view.generate(connection).await?)
}

pub(super) fn validate(count: usize, room: usize, side: &str) -> Result<i32, DomainError> {
    if room >= count || !SIDES.contains(&side) {
        return Err(DomainError::validation("Choose a room and wall to face."));
    }
    Ok(room as i32)
}

#[utoipa::path(
    get,
    path = "/projects/{id}/options/{option}/photograph/{room}/{side}",
    tag = "design",
    params(("id" = String, Path), ("option" = String, Path), ("room" = usize, Path), ("side" = String, Path)),
    responses(
        (status = 200, body = Vec<u8>, content_type = "image/png"),
        (status = 204, description = "No photograph saved"),
        (status = 404, body = ErrorResponse)
    )
)]
async fn read(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams((id, option, room, side)): Camera,
) -> Result<Response, HttpError> {
    let snapshot = lookup(&state, &user, &id, &option).await?;
    let index = validate(snapshot.design.layout.rooms.len(), room, &side)?;
    let projects = service(state, user)?;
    Ok(
        match projects.0.room_view(snapshot.id, index, &side).await? {
            Some(view) => picture(view),
            None => (
                StatusCode::NO_CONTENT,
                [(header::CACHE_CONTROL, "private, no-store")],
            )
                .into_response(),
        },
    )
}

#[utoipa::path(
    post,
    path = "/projects/{id}/options/{option}/photograph/{room}/{side}",
    tag = "design",
    params(("id" = String, Path), ("option" = String, Path), ("room" = usize, Path), ("side" = String, Path)),
    responses(
        (status = 200, body = Vec<u8>, content_type = "image/png"),
        (status = 422, body = ErrorResponse),
        (status = 429, body = ErrorResponse),
        (status = 404, body = ErrorResponse)
    )
)]
async fn create(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams((id, option, room, side)): Camera,
) -> Result<Response, HttpError> {
    // Resolve only approved options through the same owner-scoped lookup as
    // the plain render, including on cache hits and before any model calls.
    let snapshot = lookup(&state, &user, &id, &option).await?;
    let index = validate(snapshot.design.layout.rooms.len(), room, &side)?;
    snapshot.design.require_reviewed()?;
    let projects = service(state.clone(), user.clone())?;
    if let Some(view) = projects.0.room_view(snapshot.id, index, &side).await? {
        return Ok(picture(view));
    }
    let previous = if let Some(parent) = snapshot.parent {
        let prior = lookup(&state, &user, &id, &parent.to_string()).await?;
        let photo = projects
            .0
            .room_view(prior.id, index, &side)
            .await?
            .ok_or_else(|| {
                DomainError::business_rule(
                    "Make the previous option's photo first.",
                    "PHOTO_PARENT_REQUIRED",
                )
            })?;
        Some((prior.design, photo))
    } else {
        None
    };
    // An approved edit appends a single change. Previous references are
    // already present in the parent photo and never need to be sent again.
    let reference = if let Some(change) = snapshot.design.changes.last().filter(|c| c.room == room)
        && let Some(photo) = &change.reference
    {
        let crop = change
            .crop
            .ok_or_else(|| DomainError::validation("A valid object crop is required."))?;
        if !projects
            .photos(&id)
            .await?
            .iter()
            .any(|f| f.id.to_string() == *photo && f.purpose == Purpose::Reference)
        {
            return Err(DomainError::not_found("Reference", photo).into());
        }
        Some(Reference {
            jpeg: projects.content(&id, photo).await?,
            crop,
        })
    } else {
        None
    };
    let view = generate(
        &state.config.ai,
        View {
            design: snapshot.design,
            room,
            side: side.clone(),
            previous,
            reference,
        },
    )
    .await?;
    Ok(picture(
        projects
            .0
            .save_room_view(snapshot.id, index, &side, view)
            .await?,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::Cursor,
        sync::{
            Arc,
            atomic::{AtomicUsize, Ordering},
        },
    };

    use axum::{Json, Router, body::Body, http::Request, routing::post};
    use base64::{Engine, engine::general_purpose::STANDARD};
    use chisel_contracts::Recipient;
    use chisel_core::{BoxError, Change, Design, DesignRepository, Layout, ProjectService, Room};
    use chisel_database::{DbConfig, Env, create_pool, repositories::SqlxProjects};
    use image::{ImageFormat, RgbImage};
    use serde_json::{Value, json};
    use tokio::net::TcpListener;

    use crate::{
        config::ai::{Connection, Protocol},
        helpers::testing::{app_with, config, get, protected_app, send},
    };

    #[tokio::test]
    async fn private_read_and_generation_require_authentication() {
        let app = protected_app(config()).await;
        let path = "/projects/home/options/option/photograph/0/north";
        assert_eq!(
            get(app.clone(), path).await.status,
            StatusCode::UNAUTHORIZED
        );
        let req = Request::post(path).body(Body::empty()).unwrap();
        assert_eq!(send(app, req).await.status, StatusCode::UNAUTHORIZED);
    }

    fn mock_photo(content: &[Value]) -> Value {
        let decode = |i: usize| {
            let url = content[i]["image_url"]["url"].as_str().unwrap();
            let bytes = STANDARD
                .decode(url.strip_prefix("data:image/png;base64,").unwrap())
                .unwrap();
            image::load_from_memory(&bytes).unwrap().into_rgb8()
        };
        let mut frame = if content.len() == 2 {
            decode(1)
        } else {
            // Previous photograph, guide, selected crop and mask.
            assert_eq!(content.len(), 5);
            assert_eq!(decode(3).dimensions(), (50, 40));
            assert_eq!(decode(4).dimensions(), (960, 720));
            decode(2)
        };
        for pixel in frame.pixels_mut() {
            pixel[0] = pixel[0].saturating_sub(12)
        }
        let mut bytes = Cursor::new(Vec::new());
        frame.write_to(&mut bytes, ImageFormat::Png).unwrap();
        let data = STANDARD.encode(bytes.into_inner());
        json!({"model":"served","choices":[{"message":{"images":[{"image_url":{"url":format!("data:image/png;base64,{data}")}}]}}]})
    }

    #[tokio::test]
    #[ignore = "requires isolated migrated Postgres"]
    async fn approved_adjacent_views_are_private_cached_and_receive_only_crops()
    -> Result<(), BoxError> {
        let db = DbConfig::parse(&Env::load())?;
        let pool = create_pool(&db);
        let projects = ProjectService(SqlxProjects::for_caller(pool.clone(), "dev-user")?);
        let other = SqlxProjects::for_caller(pool, "00000000-0000-4000-8000-000000000001")?;
        let home = projects.create(None, "Photo test", "Private notes").await?;
        let id = home.id().to_string();
        let mut jpeg = Cursor::new(Vec::new());
        RgbImage::new(100, 80).write_to(&mut jpeg, ImageFormat::Jpeg)?;
        let photo = projects
            .attach(&id, Purpose::Reference, jpeg.into_inner())
            .await?;
        let design = Design {
            review: None,
            source: "vector".into(),
            changes: vec![],
            layout: Layout {
                estimated: false,
                questions: vec![],
                rooms: vec![Room {
                    name: "Bath".into(),
                    x: 0,
                    y: 0,
                    width: 3000,
                    depth: 3200,
                    confidence: 100,
                    openings: vec![],
                }],
            },
        };
        let base = projects
            .0
            .save_design(home.id(), None, "Plan", &design)
            .await?;
        let next = design.edited(Change {
            pattern: None,
            accent: None,
            kind: "sink".into(),
            side: "north".into(),
            room: 0,
            color: "#cc9977".into(),
            width: 600,
            height: 830,
            depth: 440,
            offset: 1150,
            reference: Some(photo.id.to_string()),
            crop: Some([250, 250, 500, 500]),
        })?;
        let edit = projects
            .0
            .save_design(home.id(), Some(base.id), "Sink", &next)
            .await?;
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let endpoint = format!("http://{}/image", listener.local_addr()?).parse()?;
        let calls = Arc::new(AtomicUsize::new(0));
        let count = calls.clone();
        let router = Router::new().route(
            "/image",
            post(move |Json(request): Json<Value>| async move {
                count.fetch_add(1, Ordering::Relaxed);
                assert!(!request.to_string().contains("Private notes"));
                Json(mock_photo(
                    request["messages"][0]["content"].as_array().unwrap(),
                ))
            }),
        );
        let task = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
        let mut conf = config();
        conf.db = db;
        conf.ai.image = Some(Connection {
            recipient: Recipient {
                provider: "mock".into(),
                model: "requested".into(),
            },
            protocol: Protocol::OpenaiChat,
            api_key: None,
            endpoint,
        });
        let app = app_with(conf, None);
        let path = |option| format!("/projects/{id}/options/{option}/photograph/0/north");
        let generate = |option| {
            send(
                app.clone(),
                Request::post(path(option)).body(Body::empty()).unwrap(),
            )
        };
        assert_eq!(
            get(app.clone(), &path(base.id)).await.status,
            StatusCode::NO_CONTENT
        );
        assert_eq!(
            generate(edit.id).await.status,
            StatusCode::UNPROCESSABLE_ENTITY
        );
        assert_eq!(calls.load(Ordering::Relaxed), 0);
        for option in [base.id, edit.id, edit.id] {
            let response = generate(option).await;
            assert_eq!(response.status, StatusCode::OK, "{}", response.body);
            assert_eq!(response.headers[header::CONTENT_TYPE], "image/png");
        }
        assert_eq!(
            get(app.clone(), &path(edit.id)).await.status,
            StatusCode::OK
        );
        assert_eq!(calls.load(Ordering::Relaxed), 2);
        task.abort();
        let saved = projects.0.room_view(edit.id, 0, "north").await?.unwrap();
        assert_eq!(saved.requested_model, "requested");
        assert_eq!(saved.served_model.as_deref(), Some("served"));
        let covers = get(app.clone(), "/projects/covers").await;
        let gallery = covers.body;
        let card = gallery["items"]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["id"] == id)
            .unwrap();
        assert_eq!(
            card["savedView"],
            json!({"option":edit.id.to_string(),"room":0,"side":"north"})
        );
        let pair = json!({"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"compare_room","arguments":{
          "project":id,"option":edit.id.to_string(),"room":0,"side":"north","source":"saved"
        }}});
        let request = Request::post("/mcp")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(pair.to_string()))?;
        let response = send(app.clone(), request).await;
        let result = response.body;
        let frames = result["result"]["content"].as_array().unwrap();
        assert_eq!(frames.len(), 2);
        for (frame, key) in frames.iter().zip([base.id, edit.id]) {
            let photo = projects.0.room_view(key, 0, "north").await?.unwrap();
            assert_eq!(
                STANDARD.decode(frame["data"].as_str().unwrap())?,
                photo.content
            );
        }
        assert_eq!(calls.load(Ordering::Relaxed), 2);
        assert!(other.room_view(edit.id, 0, "north").await?.is_none());
        assert!(
            other
                .save_room_view(edit.id, 0, "south", saved)
                .await
                .is_err()
        );
        projects.delete(&id).await?;
        assert!(projects.0.room_view(edit.id, 0, "north").await?.is_none());
        Ok(())
    }
}
