use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct ProjectInput {
    pub name: String,
    pub context: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct ProjectResponse {
    pub archived: bool,
    pub id: String,
    pub name: String,
    pub context: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct PhotoResponse {
    pub id: String,
    pub purpose: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct RoomOutline {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub depth: i32,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct ProjectCoverResponse {
    pub id: String,
    pub cover_photo: Option<String>,
    pub saved_view: Option<SavedCameraDto>,
    pub room_count: usize,
    pub option_count: i32,
    pub has_plan: bool,
    /// Plan assumptions of the current option that nobody has checked yet.
    pub open_notes: usize,
    /// UTC, RFC 3339.
    pub updated_at: String,
    pub rooms: Vec<RoomOutline>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct SavedCameraDto {
    pub option: String,
    pub room: i32,
    pub side: String,
}
