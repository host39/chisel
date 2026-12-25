//! Encrypted accounts. The server stores what the device sealed, and hands plaintext over only
//! while an account turns encryption on or off.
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
    /// Homes stored in plaintext. While `ending` is null they still have to be sealed, otherwise
    /// they are copies made for turning encryption off.
    pub homes: Vec<String>,
    /// `copying` or `copied` while encryption is being turned off.
    pub ending: Option<String>,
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

#[derive(Debug, Deserialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct EndingInput {
    /// `true` once every home was written back.
    pub copied: bool,
}

#[derive(Debug, Deserialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct ClearInput {
    /// Also delete records that were never written back. No key opens them any more.
    pub forget: bool,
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

/// The picture travels apart when a home leaves the server, and in `file` when it comes back.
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
    pub provider: String,
    pub requested_model: String,
    pub served_model: Option<String>,
    pub created: String,
}

/// One part of a home in plaintext.
#[derive(Debug, Deserialize, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(tag = "kind", content = "value", rename_all = "lowercase")]
pub enum CopyDto {
    Home(HomeCopy),
    Option(OptionCopy),
    Photo(PhotoCopy),
    View(ViewCopy),
}

#[derive(Debug, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct CopyEntry {
    pub id: String,
    pub copy: CopyDto,
}

#[derive(Debug, Deserialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct CopyInput {
    pub copy: CopyDto,
    /// The picture of a photo or a view, as base64.
    pub file: Option<String>,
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
#[serde(deny_unknown_fields)]
pub struct PreviousView {
    pub design: DesignDto,
    pub image: String,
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
    pub provider: String,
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
