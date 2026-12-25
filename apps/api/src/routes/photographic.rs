use crate::{
    config::ai::Connections,
    helpers::photographic::{RoomView, View},
};
use axum::http::StatusCode;
use chisel_core::DomainError;
use chisel_middleware::HttpError;
use chisel_render::preview::SIDES;
use tokio::sync::Semaphore;
static JOBS: Semaphore = Semaphore::const_new(1);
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
