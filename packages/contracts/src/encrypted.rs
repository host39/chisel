//! Account storage uses sealed records. Model requests are relayed without saving their contents.
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::design::{ChangeDto, LayoutDto, PlanReviewDto};

/// A value as `@rsauth/vault` seals it.
#[derive(Debug, Deserialize, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct EnvelopeDto {
    /// The key it is sealed with.
    pub kid: String,
    pub sealed: String,
}

/// What the server knows about a sealed record.
#[derive(Debug, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct RecordEntry {
    pub id: String,
    /// The home it belongs to, its own id for a home.
    pub home: String,
    /// `home`, `option`, `photo` or `view`.
    pub kind: String,
    pub version: i32,
    pub kid: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct EncryptedResponse {
    pub records: Vec<RecordEntry>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct RecordsRequest {
    pub ids: Vec<String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct RecordResponse {
    pub id: String,
    pub version: i32,
    pub envelope: EnvelopeDto,
}

#[derive(Debug, Deserialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct RecordInput {
    pub home: String,
    pub kind: String,
    /// The version this one replaces, 0 for a new record.
    pub version: i32,
    pub envelope: EnvelopeDto,
    /// The sealed picture of a photo or a view, as base64.
    pub file: Option<String>,
    /// An existing photo of the same home to retire with this new photo.
    #[cfg_attr(test, ts(optional))]
    pub replaces: Option<PhotoReplacement>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct PhotoReplacement {
    pub id: String,
    pub version: i32,
}

/// A design as it is stored.
#[derive(Debug, Deserialize, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct DesignDto {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub review: Option<PlanReviewDto>,
    pub changes: Vec<ChangeDto>,
    pub layout: LayoutDto,
    pub source: String,
}

#[derive(Debug, Deserialize, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct HomeCopy {
    pub name: String,
    pub context: String,
    pub archived: bool,
    pub updated: String,
}

#[derive(Debug, Deserialize, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct OptionCopy {
    pub parent: Option<String>,
    pub author: String,
    pub summary: String,
    pub request: Option<String>,
    pub created: String,
    pub pending: bool,
    pub kept: bool,
    pub design: DesignDto,
}

/// Metadata for a sealed photo. The file is stored separately.
#[derive(Debug, Deserialize, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct PhotoCopy {
    pub purpose: String,
    pub created: String,
}

#[derive(Debug, Deserialize, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct ViewCopy {
    pub option: String,
    pub room: i32,
    pub side: String,
    #[serde(with = "crate::ai::label")]
    #[cfg_attr(test, ts(as = "String"))]
    pub provider: String,
    #[serde(with = "crate::ai::label")]
    #[cfg_attr(test, ts(as = "String"))]
    pub requested_model: String,
    pub served_model: Option<String>,
    pub created: String,
}

/// The data inside the sealed envelope.
#[derive(Debug, Deserialize, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(tag = "kind", content = "value", rename_all = "lowercase")]
pub enum CopyDto {
    Home(HomeCopy),
    Option(OptionCopy),
    Photo(PhotoCopy),
    View(ViewCopy),
}

/// Pictures in the requests below are base64. The server keeps none of them.
#[derive(Debug, Deserialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct ReadPlanInput {
    pub photo: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct CorrectPlanInput {
    pub role: String,
    pub layout: LayoutDto,
    pub answers: Vec<String>,
    pub photo: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct ReferenceInput {
    pub id: String,
    pub photo: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct EditInput {
    pub context: String,
    pub design: DesignDto,
    pub room: usize,
    pub instruction: String,
    pub reference: Option<ReferenceInput>,
}

#[derive(Debug, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct EditResponse {
    pub summary: String,
    pub design: DesignDto,
}

#[derive(Debug, Deserialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct PreviousView {
    pub design: DesignDto,
    pub image: String,
    // Attribution saved with this image, retained only if the image is reused.
    #[serde(with = "crate::ai::label")]
    #[cfg_attr(test, ts(as = "String"))]
    pub provider: String,
    #[serde(with = "crate::ai::label")]
    #[cfg_attr(test, ts(as = "String"))]
    pub requested_model: String,
    pub served_model: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct PhotographInput {
    pub design: DesignDto,
    pub room: usize,
    pub side: String,
    pub previous: Option<PreviousView>,
    /// The photo of the last change's reference object.
    pub reference: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct ViewImage {
    pub room: i32,
    pub side: String,
    pub image: String,
    #[serde(with = "crate::ai::label")]
    #[cfg_attr(test, ts(as = "String"))]
    pub provider: String,
    #[serde(with = "crate::ai::label")]
    #[cfg_attr(test, ts(as = "String"))]
    pub requested_model: String,
    pub served_model: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct SampleOptionResponse {
    pub summary: String,
    pub design: DesignDto,
    pub views: Vec<ViewImage>,
}

/// The bundled example home, for the device to seal. Each option follows the one before.
#[derive(Debug, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct SampleResponse {
    pub name: String,
    pub context: String,
    pub options: Vec<SampleOptionResponse>,
    pub reference: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_saved_or_reused_photo_requires_a_named_maker() {
        let mut saved = json!({
            "option":"00000000-0000-4000-8000-000000000002", "room":0, "side":"north",
            "provider":"Example AI", "requestedModel":"painter", "servedModel":"painter-2025",
            "created":"2026-01-02T03:04:05Z"
        });
        let mut previous = json!({
            "design":{"layout":{"rooms":[],"questions":[],"estimated":false},"changes":[],"source":"plan"},
            "image":"YQ==","provider":"Example AI","requestedModel":"painter","servedModel":null
        });
        let mut image = ViewImage {
            room: 0,
            side: "north".into(),
            image: "YQ==".into(),
            provider: "Example".into(),
            requested_model: "painter".into(),
            served_model: None,
        };
        assert!(serde_json::to_value(&image).is_ok());
        image.provider.clear();
        assert!(serde_json::to_value(&image).is_err());
        image.provider = "Example".into();
        image.requested_model = " ".into();
        assert!(serde_json::to_value(&image).is_err());

        for field in ["provider", "requestedModel"] {
            for label in ["", "  ", "a\nb", &"é".repeat(101)] {
                for value in [&mut saved, &mut previous] {
                    value[field] = json!(label);
                }
                assert!(serde_json::from_value::<ViewCopy>(saved.clone()).is_err());
                assert!(serde_json::from_value::<PreviousView>(previous.clone()).is_err());
            }
            saved[field] = json!("Example");
            previous[field] = json!("Example");
            assert!(serde_json::from_value::<ViewCopy>(saved.clone()).is_ok());
            assert!(serde_json::from_value::<PreviousView>(previous.clone()).is_ok());
        }
    }
}
