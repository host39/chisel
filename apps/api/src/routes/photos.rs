use axum::http::StatusCode;
use chisel_core::DomainError;
use chisel_middleware::HttpError;
use chisel_render::photo;
use tokio::sync::Semaphore;
static DECODERS: Semaphore = Semaphore::const_new(2);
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
