use crate::{config::AppState, routes::projects::service};
use axum::{
    Extension, Json,
    extract::{DefaultBodyLimit, State},
    http::{StatusCode, header},
    response::IntoResponse,
};
use chisel_contracts::{DetailsResponse, ErrorResponse, ListResponse, PhotoResponse};
use chisel_core::{DomainError, DomainResult, Photo, Purpose};
use chisel_middleware::{HttpError, PathParams, RawBody, UserId};
use image::{
    DynamicImage, ImageDecoder, ImageFormat, ImageReader, Limits, codecs::jpeg::JpegEncoder,
};
use std::io::Cursor;
use tokio::sync::Semaphore;
use utoipa_axum::{router::OpenApiRouter, routes};

const MAX_BYTES: usize = 12 * 1024 * 1024;
static DECODERS: Semaphore = Semaphore::const_new(2);

pub fn router() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(list))
        .routes(routes!(upload))
        .routes(routes!(read, remove))
        .layer(DefaultBodyLimit::max(MAX_BYTES))
}
fn response(photo: Photo) -> PhotoResponse {
    PhotoResponse {
        id: photo.id.to_string(),
        purpose: photo.purpose.label().to_owned(),
    }
}

fn invalid() -> DomainError {
    DomainError::validation("Choose a valid JPEG or PNG of at most 16 megapixels.")
}
pub(super) fn normalize(bytes: &[u8]) -> DomainResult<Vec<u8>> {
    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|_| invalid())?;
    if !matches!(reader.format(), Some(ImageFormat::Png | ImageFormat::Jpeg)) {
        return Err(invalid());
    }
    let mut limits = Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(128 * 1024 * 1024);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(|_| invalid())?;
    let (width, height) = decoder.dimensions();
    if u64::from(width) * u64::from(height) > 16_000_000 || decoder.total_bytes() > 96 * 1024 * 1024
    {
        return Err(invalid());
    }
    let orientation = decoder.orientation().map_err(|_| invalid())?;
    let mut image = DynamicImage::from_decoder(decoder).map_err(|_| invalid())?;
    image.apply_orientation(orientation);
    // Flatten transparent drawings on white and discard all original metadata.
    let mut pixels = image.into_rgba8();
    for pixel in pixels.pixels_mut() {
        let alpha = u16::from(pixel[3]);
        for channel in &mut pixel.0[..3] {
            *channel = (255 - (255 - u16::from(*channel)) * alpha / 255) as u8;
        }
        pixel[3] = 255;
    }
    let mut output = Vec::new();
    JpegEncoder::new_with_quality(&mut output, 93)
        .encode_image(&DynamicImage::ImageRgba8(pixels).into_rgb8())
        .map_err(|_| invalid())?;
    Ok(output)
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
    let permit = DECODERS.try_acquire().map_err(|_| HttpError::Status {
        status: StatusCode::TOO_MANY_REQUESTS,
        body: ErrorResponse::new("Image processing is busy. Try again.", "IMAGE_BUSY").into(),
    })?;
    let bytes = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        normalize(&body)
    })
    .await
    .map_err(|e| DomainError::internal("photos.normalize.failed", e))??;
    let photo = projects.attach(&id, purpose, bytes).await?;
    Ok((
        StatusCode::CREATED,
        Json(DetailsResponse {
            data: response(photo),
        }),
    ))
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

    #[test]
    fn rejects_fake_images() {
        for bytes in [b"<svg/>".as_slice(), b"\xff\xd8\xff", b""] {
            assert!(normalize(bytes).is_err());
        }
    }
    #[test]
    fn converts_transparent_plans_to_opaque_white() {
        let mut png = Cursor::new(Vec::new());
        DynamicImage::new_rgba8(32, 32)
            .write_to(&mut png, ImageFormat::Png)
            .unwrap();
        let clean = normalize(png.get_ref()).unwrap();
        assert_eq!(image::guess_format(&clean).unwrap(), ImageFormat::Jpeg);
        assert_eq!(
            image::load_from_memory(&clean)
                .unwrap()
                .to_rgb8()
                .get_pixel(0, 0)
                .0,
            [255; 3]
        );
    }
}
