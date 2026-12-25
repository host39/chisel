use crate::config::AppState;
use axum::{Extension, Json, extract::State, http::StatusCode};
use chisel_contracts::{
    DetailsResponse, ErrorResponse, ListResponse, ProjectCreate, ProjectResponse, ProjectUpdate,
};
use chisel_core::{Project, ProjectService};
use chisel_database::repositories::SqlxProjects;
use chisel_middleware::{HttpError, JsonBody, PathParams, UserId};
use utoipa_axum::{router::OpenApiRouter, routes};

pub fn router() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(list, create))
        .routes(routes!(covers))
        .routes(routes!(get, update, delete))
        .routes(routes!(archive))
        .routes(routes!(restore))
}
pub(super) fn service(
    state: AppState,
    user: UserId,
) -> Result<ProjectService<SqlxProjects>, HttpError> {
    Ok(ProjectService(SqlxProjects::for_caller(state.db, &user.0)?))
}
pub(super) fn response(project: Project) -> ProjectResponse {
    ProjectResponse {
        archived: project.archived(),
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
#[utoipa::path(post,path="/projects",tag="projects",request_body=ProjectCreate,responses((status=201,body=DetailsResponse<ProjectResponse>),(status=400,body=ErrorResponse),(status=401,body=ErrorResponse)))]
async fn create(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    JsonBody(input): JsonBody<ProjectCreate>,
) -> Result<(StatusCode, Details), HttpError> {
    let project = service(state, user)?
        .create(input.id.as_deref(), &input.name, &input.context)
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
    PathParams(id): PathParams<String>,
) -> Result<Details, HttpError> {
    let project = service(state, user)?.get(&id).await?;
    Ok(Json(DetailsResponse {
        data: response(project),
    }))
}
#[utoipa::path(put,path="/projects/{id}",tag="projects",params(("id"=String,Path)),request_body=ProjectUpdate,responses((status=200,body=DetailsResponse<ProjectResponse>),(status=400,body=ErrorResponse),(status=404,body=ErrorResponse),(status=401,body=ErrorResponse),(status=422,body=ErrorResponse)))]
async fn update(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams(id): PathParams<String>,
    JsonBody(input): JsonBody<ProjectUpdate>,
) -> Result<Details, HttpError> {
    let project = service(state, user)?
        .update(
            &id,
            &input.name,
            &input.context,
            input
                .original
                .as_ref()
                .map(|original| (original.name.as_str(), original.context.as_str())),
        )
        .await?;
    Ok(Json(DetailsResponse {
        data: response(project),
    }))
}
#[utoipa::path(
    put, path = "/projects/{id}/restore", tag = "projects",
    params(("id" = String, Path)),
    responses((status = 200, body = DetailsResponse<ProjectResponse>), (status = 404, body = ErrorResponse), (status = 401, body = ErrorResponse))
)]
async fn restore(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams(id): PathParams<String>,
) -> Result<Details, HttpError> {
    let project = service(state, user)?.set_archived(&id, false).await?;
    Ok(Json(DetailsResponse {
        data: response(project),
    }))
}

#[utoipa::path(
    put, path = "/projects/{id}/archive", tag = "projects",
    params(("id" = String, Path)),
    responses((status = 200, body = DetailsResponse<ProjectResponse>), (status = 404, body = ErrorResponse), (status = 401, body = ErrorResponse))
)]
async fn archive(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams(id): PathParams<String>,
) -> Result<Details, HttpError> {
    let project = service(state, user)?.set_archived(&id, true).await?;
    Ok(Json(DetailsResponse {
        data: response(project),
    }))
}

#[utoipa::path(delete,path="/projects/{id}",tag="projects",params(("id"=String,Path)),responses((status=204),(status=404,body=ErrorResponse),(status=401,body=ErrorResponse)))]
async fn delete(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams(id): PathParams<String>,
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
        for action in ["archive", "restore"] {
            let request = Request::put(format!(
                "/projects/00000000-0000-4000-8000-000000000001/{action}"
            ))
            .body(Body::empty())
            .unwrap();
            assert_eq!(
                send(protected_app(config()).await, request).await.status,
                StatusCode::UNAUTHORIZED
            );
        }
        let option = "/projects/00000000-0000-4000-8000-000000000001/options/00000000-0000-4000-8000-000000000002";
        for request in [
            Request::put(format!("{option}/keep")),
            Request::get(format!("{option}/marks/0/north")),
        ] {
            let request = request.body(Body::empty()).unwrap();
            assert_eq!(
                send(protected_app(config()).await, request).await.status,
                StatusCode::UNAUTHORIZED
            );
        }
        assert_eq!(
            get(protected_app(config()).await, "/projects").await.status,
            StatusCode::UNAUTHORIZED
        );
    }
    #[tokio::test]
    async fn rejects_owner_override_and_blank_names() {
        for input in [
            r#"{"name":"Flat","context":"","owner":"other"}"#,
            r#"{"name":"Flat","context":"","archived":true}"#,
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

use chisel_contracts::{ProjectCoverResponse, RoomOutline};
use chisel_core::ProjectRepository;
#[utoipa::path(get,path="/projects/covers",tag="projects",responses((status=200,body=ListResponse<ProjectCoverResponse>),(status=401,body=ErrorResponse)))]
async fn covers(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
) -> Result<impl axum::response::IntoResponse, HttpError> {
    let rows = service(state, user)?.0.covers().await?;
    let result = ListResponse {
        total: rows.len() as u64,
        items: rows
            .into_iter()
            .map(|row| ProjectCoverResponse {
                id: row.id.to_string(),
                cover_photo: row.cover_photo.map(|id| id.to_string()),
                saved_view: row
                    .saved_view
                    .map(|camera| chisel_contracts::SavedCameraDto {
                        option: camera.option,
                        room: camera.room,
                        side: camera.side,
                    }),
                room_count: row.rooms.len(),
                option_count: row.option_count,
                has_plan: row.has_plan,
                open_notes: row.open_notes,
                updated_at: row.updated,
                rooms: row
                    .rooms
                    .into_iter()
                    .map(|r| RoomOutline {
                        x: r.x,
                        y: r.y,
                        width: r.width,
                        depth: r.depth,
                    })
                    .collect(),
            })
            .collect(),
    };
    Ok((
        [(axum::http::header::CACHE_CONTROL, "private, no-store")],
        Json(result),
    ))
}
