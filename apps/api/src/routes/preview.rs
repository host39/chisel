use crate::config::AppState;
use axum::{
    Extension, Json,
    extract::State,
    http::{StatusCode, header},
    response::IntoResponse,
};
use chisel_contracts::{ErrorResponse, ListResponse, MarkResponse};
use chisel_core::{DesignRepository, DomainError, DomainResult, ProjectService, Snapshot};
use chisel_database::repositories::SqlxProjects;
use chisel_middleware::{HttpError, PathParams, UserId};
use chisel_render::preview;
use tokio::sync::Semaphore;
use utoipa_axum::{router::OpenApiRouter, routes};

// A cancelled HTTP request may leave its CPU render finishing in spawn_blocking.
// Allow two new comparison pairs to wait briefly during rapid camera changes.
static WAITING: Semaphore = Semaphore::const_new(4);
static RENDERS: Semaphore = Semaphore::const_new(2);
pub fn router() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(render))
        .routes(routes!(marks))
}

pub(super) async fn lookup(
    state: &AppState,
    user: &UserId,
    id: &str,
    option: &str,
) -> DomainResult<Snapshot> {
    let projects = ProjectService(SqlxProjects::for_caller(state.db.clone(), &user.0)?);
    let home = projects.get(id).await?;
    projects
        .0
        .designs(home.id())
        .await?
        .into_iter()
        .find(|row| row.id.to_string() == option)
        .ok_or_else(|| DomainError::not_found("Option", option))
}
pub(super) async fn picture(
    snapshot: Snapshot,
    room: usize,
    side: String,
) -> Result<Vec<u8>, HttpError> {
    let busy = || HttpError::Status {
        status: StatusCode::TOO_MANY_REQUESTS,
        body: ErrorResponse::new("Preview busy. Try again.", "RENDER_BUSY").into(),
    };
    let waiting = WAITING.try_acquire().map_err(|_| busy())?;
    let permit = tokio::time::timeout(std::time::Duration::from_secs(5), RENDERS.acquire())
        .await
        .map_err(|_| busy())?
        .map_err(|_| busy())?;
    drop(waiting);
    let bytes = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        preview::render(&snapshot.design, room, &side)
    })
    .await
    .map_err(|e| DomainError::internal("preview.render.failed", e))??;
    Ok(bytes)
}
#[utoipa::path(get,path="/projects/{id}/options/{option}/preview/{room}/{side}",tag="design",params(("id"=String,Path),("option"=String,Path),("room"=usize,Path),("side"=String,Path)),responses((status=200,body=Vec<u8>,content_type="image/png"),(status=404,body=ErrorResponse)))]
async fn render(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams((id, option, room, side)): PathParams<(String, String, usize, String)>,
) -> Result<impl IntoResponse, HttpError> {
    let snapshot = lookup(&state, &user, &id, &option).await?;
    let bytes = picture(snapshot, room, side).await?;
    Ok((
        [
            (header::CONTENT_TYPE, "image/png"),
            (header::CACHE_CONTROL, "private, no-store"),
        ],
        bytes,
    ))
}

#[utoipa::path(
    get, path = "/projects/{id}/options/{option}/marks/{room}/{side}", tag = "design",
    params(("id" = String, Path), ("option" = String, Path), ("room" = usize, Path), ("side" = String, Path)),
    responses((status = 200, body = ListResponse<MarkResponse>), (status = 404, body = ErrorResponse))
)]
async fn marks(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams((id, option, room, side)): PathParams<(String, String, usize, String)>,
) -> Result<Json<ListResponse<MarkResponse>>, HttpError> {
    let snapshot = lookup(&state, &user, &id, &option).await?;
    let found = tokio::task::spawn_blocking(move || preview::marks(&snapshot.design, room, &side))
        .await
        .map_err(|e| DomainError::internal("preview.marks.failed", e))??;
    Ok(Json(ListResponse {
        total: found.len() as u64,
        items: found
            .into_iter()
            .map(|mark| MarkResponse {
                change: mark.change,
                pin: mark.pin,
                outline: mark.outline,
            })
            .collect(),
    }))
}
