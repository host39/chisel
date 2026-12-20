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
    pub id: String,
    pub parent: Option<String>,
    pub source: String,
    pub summary: String,
    pub layout: LayoutDto,
}
