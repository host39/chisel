use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

#[derive(Debug, Serialize, Deserialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct OpeningDto {
    pub side: String,
    pub kind: String,
    pub offset: i32,
    pub width: i32,
}
#[derive(Debug, Serialize, Deserialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct RoomDto {
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub depth: i32,
    pub confidence: u8,
    pub openings: Vec<OpeningDto>,
}
#[derive(Debug, Serialize, Deserialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct LayoutDto {
    pub rooms: Vec<RoomDto>,
    pub estimated: bool,
    pub questions: Vec<String>,
}
#[derive(Debug, Serialize, Deserialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct OptionResponse {
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub review: Option<PlanReviewDto>,
    pub changes: Vec<ChangeDto>,
    pub id: String,
    pub parent: Option<String>,
    pub source: String,
    pub summary: String,
    pub layout: LayoutDto,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct ChangeDto {
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub pattern: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub accent: Option<String>,
    pub room: usize,
    pub kind: String,
    pub side: String,
    pub color: String,
    pub width: i32,
    pub depth: i32,
    pub height: i32,
    pub offset: i32,
    pub reference: Option<String>,
    pub crop: Option<[u16; 4]>,
}
#[derive(Debug, Serialize, Deserialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct EditRequest {
    pub room: usize,
    pub instruction: String,
    pub reference: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct PlanReviewDto {
    pub photo: Option<String>,
    pub original: Option<String>,
    pub answers: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct PlanCorrection {
    pub role: String,
    pub answers: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct PlanDecision {
    pub layout: Option<LayoutDto>,
    pub answers: Vec<String>,
}
