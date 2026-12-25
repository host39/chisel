use crate::{config::AppState, routes::projects::service};
use axum::{
    Extension, Json,
    extract::State,
    http::{StatusCode, header},
    response::IntoResponse,
};
use chisel_contracts::{DetailsResponse, ErrorResponse, ListResponse, PhotoResponse};
use chisel_core::{DomainError, Photo, Purpose};
use chisel_middleware::{HttpError, PathParams, RawBody, UserId};
use chisel_render::photo;
use tokio::sync::Semaphore;
use utoipa_axum::{router::OpenApiRouter, routes};

/// The body limit of [`router`], for its mount outside the guard.
pub(super) const MAX_BYTES: usize = 12 * 1024 * 1024;
static DECODERS: Semaphore = Semaphore::const_new(2);

pub fn router() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(list))
        .routes(routes!(upload))
        .routes(routes!(replace_plan))
        .routes(routes!(read, remove))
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
    use std::io::Cursor;

    use axum::{Router, body::Body, http::Request};
    use chisel_core::{BoxError, ProjectService};
    use chisel_database::{DbConfig, Env, repositories::SqlxProjects};
    use image::{ImageFormat, RgbImage};
    use serde_json::{Value, json};

    use crate::helpers::testing::{
        app, call, config, protected_app, register, send, sign_out_during, stored_account,
    };

    /// A picture that no format makes smaller.
    fn noise() -> Vec<u8> {
        let mut seed = 1_u32;
        let picture = RgbImage::from_fn(1000, 1000, |_, _| {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let [red, green, blue, _] = seed.to_be_bytes();
            image::Rgb([red, green, blue])
        });
        let mut bytes = Cursor::new(vec![]);
        picture.write_to(&mut bytes, ImageFormat::Png).unwrap();
        bytes.into_inner()
    }

    fn sending(token: &str, path: &str, body: Vec<u8>) -> Request<Body> {
        Request::post(path)
            .header("Authorization", format!("Bearer {token}"))
            .body(Body::from(body))
            .unwrap()
    }

    async fn total(app: &Router, token: &str, home: &str) -> Value {
        let path = format!("/projects/{home}/photos");
        let reply = call(app, token, "GET", &path, Value::Null).await;
        reply.body["total"].clone()
    }

    #[tokio::test]
    async fn oversized_uploads_return_the_error_envelope() {
        let request = Request::post("/projects/home/uploads/reference")
            .body(Body::from(vec![0; MAX_BYTES + 1]))
            .unwrap();
        let response = send(app(), request).await;
        assert_eq!(response.status, StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(response.body["code"], "PAYLOAD_TOO_LARGE");

        let guarded = protected_app(config()).await;
        let token = register(&guarded).await;
        let usual = 2 * 1024 * 1024;
        for (path, largest) in [
            ("/projects/home/uploads/reference", MAX_BYTES),
            ("/encrypted/read", super::super::encrypted::MAX_BYTES),
            ("/projects", usual),
        ] {
            let request = sending(&token, path, vec![0; largest + 1]);
            let response = send(guarded.clone(), request).await;
            assert_eq!(response.status, StatusCode::PAYLOAD_TOO_LARGE, "{path}");
            assert_eq!(response.body["code"], "PAYLOAD_TOO_LARGE");
        }
    }

    #[tokio::test]
    #[ignore = "requires isolated migrated Postgres"]
    async fn a_large_upload_is_kept_unless_the_session_ends_first() -> Result<(), BoxError> {
        let mut conf = config();
        conf.db = DbConfig::parse(&Env::load())?;
        let (app, token, user) = stored_account(conf.clone()).await?;
        let home = call(
            &app,
            &token,
            "POST",
            "/projects",
            json!({"name":"Home","context":""}),
        )
        .await;
        let home = home.body["data"]["id"]
            .as_str()
            .ok_or("no home")?
            .to_owned();
        let path = format!("/projects/{home}/uploads/reference");
        let picture = noise();
        assert!(picture.len() > 2 * 1024 * 1024);
        let kept = send(app.clone(), sending(&token, &path, picture.clone())).await;
        assert_eq!(kept.status, StatusCode::CREATED, "{}", kept.body);
        assert_eq!(total(&app, &token, &home).await, 1);

        sign_out_during(&app, sending(&token, &path, picture)).await;
        let pool = chisel_database::create_pool(&conf.db);
        let projects = SqlxProjects::for_caller(pool, &user)?;
        assert_eq!(ProjectService(projects).photos(&home).await?.len(), 1);
        Ok(())
    }
}
