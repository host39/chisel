use crate::{
    config::ai::Connections,
    helpers::provider,
    routes::designs::{READ_PLAN, reading},
};
use chisel_contracts::LayoutDto;
use chisel_core::{DomainError, DomainResult, Layout};
use serde_json::json;
/// Asks the chosen model to correct a layout. The role is explicit: never switch recipients on
/// failure.
pub(super) async fn corrected(
    ai: &Connections,
    role: &str,
    layout: &Layout,
    answers: &[String],
    photo: Option<Vec<u8>>,
) -> DomainResult<LayoutDto> {
    let connection = match role {
        "vision" if photo.is_none() => {
            return Err(DomainError::validation("Choose a plan read from an image."));
        }
        "vision" => ai.vision.as_ref().ok_or_else(|| {
            DomainError::business_rule("Plan reading is unavailable.", "VISION_DISABLED")
        })?,
        "chat" => ai.chat.as_ref().ok_or_else(|| {
            DomainError::business_rule("Plan correction is unavailable.", "CHAT_DISABLED")
        })?,
        _ => return Err(DomainError::validation("Choose chat or vision.")),
    };
    let context = json!({"layout":layout,"answers":answers});
    let prompt = format!(
        "{READ_PLAN}\nCorrect this layout using the answers as evidence. Later corrections override earlier answers. Preserve unrelated rooms, coordinates, names and openings. Keep the estimated flag unless dimensions resolve the scale. Ask only remaining material questions. Return the complete layout.\n{context}"
    );
    let photo = photo.filter(|_| role == "vision");
    reading(&provider::complete(connection, &prompt, photo.as_deref()).await?)
}
