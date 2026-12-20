use crate::config::AppState;
use axum::{
    Extension, Json,
    extract::{Path, State},
    http::StatusCode,
};
use chisel_contracts::{
    DetailsResponse, ErrorResponse, ListResponse, ProjectInput, ProjectResponse,
};
use chisel_core::{Project, ProjectService};
use chisel_database::repositories::SqlxProjects;
use chisel_middleware::{HttpError, JsonBody, UserId};
use utoipa_axum::{router::OpenApiRouter, routes};

pub fn router() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(list, create))
        .routes(routes!(get, update, delete))
}
pub(super) fn service(
    state: AppState,
    user: UserId,
) -> Result<ProjectService<SqlxProjects>, HttpError> {
    Ok(ProjectService(SqlxProjects::for_caller(state.db, &user.0)?))
}
fn response(project: Project) -> ProjectResponse {
    ProjectResponse {
        id: project.id().to_string(),
        name: project.details().name().to_owned(),
        context: project.details().context().to_owned(),
    }
}
type Details = Json<DetailsResponse<ProjectResponse>>;

#[utoipa::path(get,path="/projects",tag="projects",responses((status=200,body=ListResponse<ProjectResponse>),(status=401,body=ErrorResponse)))]
async fn list(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
) -> Result<Json<ListResponse<ProjectResponse>>, HttpError> {
    let projects = service(state, user)?.list().await?;
    Ok(Json(ListResponse {
        total: projects.len() as u64,
        items: projects.into_iter().map(response).collect(),
    }))
}
#[utoipa::path(post,path="/projects",tag="projects",request_body=ProjectInput,responses((status=201,body=DetailsResponse<ProjectResponse>),(status=400,body=ErrorResponse),(status=401,body=ErrorResponse)))]
async fn create(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    JsonBody(input): JsonBody<ProjectInput>,
) -> Result<(StatusCode, Details), HttpError> {
    let project = service(state, user)?
        .create(&input.name, &input.context)
        .await?;
    Ok((
        StatusCode::CREATED,
        Json(DetailsResponse {
            data: response(project),
        }),
    ))
}
#[utoipa::path(get,path="/projects/{id}",tag="projects",params(("id"=String,Path)),responses((status=200,body=DetailsResponse<ProjectResponse>),(status=404,body=ErrorResponse),(status=401,body=ErrorResponse)))]
async fn get(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    Path(id): Path<String>,
) -> Result<Details, HttpError> {
    let project = service(state, user)?.get(&id).await?;
    Ok(Json(DetailsResponse {
        data: response(project),
    }))
}
#[utoipa::path(put,path="/projects/{id}",tag="projects",params(("id"=String,Path)),request_body=ProjectInput,responses((status=200,body=DetailsResponse<ProjectResponse>),(status=400,body=ErrorResponse),(status=404,body=ErrorResponse),(status=401,body=ErrorResponse)))]
async fn update(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    Path(id): Path<String>,
    JsonBody(input): JsonBody<ProjectInput>,
) -> Result<Details, HttpError> {
    let project = service(state, user)?
        .update(&id, &input.name, &input.context)
        .await?;
    Ok(Json(DetailsResponse {
        data: response(project),
    }))
}
#[utoipa::path(delete,path="/projects/{id}",tag="projects",params(("id"=String,Path)),responses((status=204),(status=404,body=ErrorResponse),(status=401,body=ErrorResponse)))]
async fn delete(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    Path(id): Path<String>,
) -> Result<StatusCode, HttpError> {
    service(state, user)?.delete(&id).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use crate::helpers::testing::{app, config, get, protected_app, send};
    use axum::{
        body::Body,
        http::{Request, StatusCode},
    };
    #[tokio::test]
    async fn requires_sign_in() {
        assert_eq!(
            get(protected_app(config()).await, "/projects").await.status,
            StatusCode::UNAUTHORIZED
        );
    }
    #[tokio::test]
    async fn rejects_owner_override_and_blank_names() {
        for input in [
            r#"{"name":"Flat","context":"","owner":"other"}"#,
            r#"{"name":" ","context":""}"#,
        ] {
            let request = Request::post("/projects")
                .header("Content-Type", "application/json")
                .body(Body::from(input))
                .unwrap();
            assert_eq!(send(app(), request).await.status, StatusCode::BAD_REQUEST);
        }
    }
}
