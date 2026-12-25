use axum::http::StatusCode;
use chisel_contracts::ErrorResponse;
use chisel_core::{Design, DomainError};
use chisel_middleware::HttpError;
use chisel_render::preview;
use tokio::sync::Semaphore;

// A cancelled HTTP request may leave its CPU render finishing in spawn_blocking.
// Allow two new comparison pairs to wait briefly during rapid camera changes.
static WAITING: Semaphore = Semaphore::const_new(4);
static RENDERS: Semaphore = Semaphore::const_new(2);
pub(super) async fn picture(
    design: Design,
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
        preview::render(&design, room, &side)
    })
    .await
    .map_err(|e| DomainError::internal("preview.render.failed", e))??;
    Ok(bytes)
}
