use crate::{config::AppState, routes::projects::service};
use axum::{
    Extension, Json,
    extract::{DefaultBodyLimit, State},
    http::{StatusCode, header},
    response::IntoResponse,
};
use chisel_contracts::{DetailsResponse, ErrorResponse, ListResponse, PhotoResponse};
use chisel_core::{DomainError, Photo, Purpose};
use chisel_middleware::{HttpError, PathParams, RawBody, UserId};
use chisel_render::photo;
use tokio::sync::Semaphore;
use utoipa_axum::{router::OpenApiRouter, routes};

const MAX_BYTES: usize = 12 * 1024 * 1024;
static DECODERS: Semaphore = Semaphore::const_new(2);

pub fn router() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(list))
        .routes(routes!(upload))
        .routes(routes!(replace_plan))
        .routes(routes!(read, remove))
        .layer(DefaultBodyLimit::max(MAX_BYTES))
}
/// Decodes and cleans an upload, two at a time.
pub(super) async fn clean(body: impl AsRef<[u8]> + Send + 'static) -> Result<Vec<u8>, HttpError> {
    let permit = DECODERS.try_acquire().map_err(|_| {
        HttpError::status(
            StatusCode::TOO_MANY_REQUESTS,
            "Image processing is busy. Try again.",
            "IMAGE_BUSY",
        )
    })?;
    let bytes = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        photo::normalize(body.as_ref())
    })
    .await
    .map_err(|e| DomainError::internal("photos.normalize.failed", e))??;
    Ok(bytes)
}

fn response(photo: Photo) -> PhotoResponse {
    PhotoResponse {
        id: photo.id.to_string(),
        purpose: photo.purpose.label().to_owned(),
    }
}

#[utoipa::path(get,path="/projects/{id}/photos",tag="photos",params(("id"=String,Path)),responses((status=200,body=ListResponse<PhotoResponse>),(status=404,body=ErrorResponse)))]
async fn list(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams(id): PathParams<String>,
) -> Result<Json<ListResponse<PhotoResponse>>, HttpError> {
    let photos = service(state, user)?.photos(&id).await?;
    Ok(Json(ListResponse {
        total: photos.len() as u64,
        items: photos.into_iter().map(response).collect(),
    }))
}
#[utoipa::path(post,path="/projects/{id}/uploads/{purpose}",tag="photos",params(("id"=String,Path),("purpose"=String,Path)),request_body(content=Vec<u8>,content_type="application/octet-stream"),responses((status=201,body=DetailsResponse<PhotoResponse>),(status=400,body=ErrorResponse),(status=404,body=ErrorResponse),(status=422,body=ErrorResponse),(status=413,body=ErrorResponse)))]
async fn upload(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams((id, purpose)): PathParams<(String, String)>,
    RawBody(body): RawBody,
) -> Result<(StatusCode, Json<DetailsResponse<PhotoResponse>>), HttpError> {
    let projects = service(state, user)?;
    let purpose = Purpose::parse(&purpose)?;
    projects.get(&id).await?;
    let bytes = clean(body).await?;
    let photo = projects.attach(&id, purpose, bytes).await?;
    Ok((
        StatusCode::CREATED,
        Json(DetailsResponse {
            data: response(photo),
        }),
    ))
}
#[utoipa::path(
    put, path = "/projects/{id}/uploads/plan/{previous}", tag = "photos",
    params(("id" = String, Path), ("previous" = String, Path)),
    request_body(content = Vec<u8>, content_type = "application/octet-stream"),
    responses((status = 200, body = DetailsResponse<PhotoResponse>), (status = 400, body = ErrorResponse),
        (status = 404, body = ErrorResponse), (status = 413, body = ErrorResponse))
)]
async fn replace_plan(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams((id, previous)): PathParams<(String, String)>,
    RawBody(body): RawBody,
) -> Result<Json<DetailsResponse<PhotoResponse>>, HttpError> {
    let projects = service(state, user)?;
    projects.get(&id).await?;
    let bytes = clean(body).await?;
    let photo = projects.replace_plan(&id, &previous, bytes).await?;
    Ok(Json(DetailsResponse {
        data: response(photo),
    }))
}

#[utoipa::path(get,path="/projects/{id}/photos/{photo}",tag="photos",params(("id"=String,Path),("photo"=String,Path)),responses((status=200,body=Vec<u8>,content_type="image/jpeg"),(status=404,body=ErrorResponse)))]
async fn read(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams((id, photo)): PathParams<(String, String)>,
) -> Result<impl IntoResponse, HttpError> {
    let bytes = service(state, user)?.content(&id, &photo).await?;
    Ok((
        [
            (header::CONTENT_TYPE, "image/jpeg"),
            (header::CACHE_CONTROL, "private, no-store"),
        ],
        bytes,
    ))
}
#[utoipa::path(delete,path="/projects/{id}/photos/{photo}",tag="photos",params(("id"=String,Path),("photo"=String,Path)),responses((status=204),(status=404,body=ErrorResponse)))]
async fn remove(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams((id, photo)): PathParams<(String, String)>,
) -> Result<StatusCode, HttpError> {
    service(state, user)?.remove(&id, &photo).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::helpers::testing::{app, send};
    use axum::{body::Body, http::Request};

    #[tokio::test]
    async fn oversized_uploads_return_the_error_envelope() {
        let request = Request::post("/projects/home/uploads/reference")
            .body(Body::from(vec![0; MAX_BYTES + 1]))
            .unwrap();
        let response = send(app(), request).await;
        assert_eq!(response.status, StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(response.body["code"], "PAYLOAD_TOO_LARGE");
    }
}
