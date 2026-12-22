//! Single-level layouts use millimetres. Each room owns the faces of its four walls.
use crate::{DomainError, DomainResult};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Opening {
    pub side: String,
    pub kind: String,
    pub offset: i32,
    pub width: i32,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Room {
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub depth: i32,
    pub confidence: u8,
    pub openings: Vec<Opening>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Layout {
    pub rooms: Vec<Room>,
    pub estimated: bool,
    pub questions: Vec<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PlanReview {
    /// Identifier of the exact source image. Keep unrelated replacement plans private.
    pub photo: Option<String>,
    /// An explicit decision starts an independent layout with its own cameras.
    pub original: Option<String>,
    pub answers: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Design {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub review: Option<PlanReview>,
    #[serde(default)]
    pub changes: Vec<Change>,
    pub layout: Layout,
    pub source: String,
}
impl Design {
    /// Assumptions still waiting for an answer: uncertain rooms, the reader's
    /// questions and an estimated scale.
    pub fn open_notes(&self) -> usize {
        if self.review.as_ref().is_some_and(|r| r.original.is_some()) {
            return 0;
        }
        let uncertain = self
            .layout
            .rooms
            .iter()
            .filter(|room| room.confidence < 65 || room.name.trim().eq_ignore_ascii_case("unknown"))
            .count();
        uncertain + self.layout.questions.len() + usize::from(self.layout.estimated)
    }

    pub fn require_reviewed(&self) -> DomainResult<()> {
        if self.open_notes() > 0 {
            return Err(DomainError::business_rule(
                "Check this floor plan and accept or correct its assumptions first.",
                "PLAN_REVIEW_REQUIRED",
            ));
        }
        Ok(())
    }
}

/// A fixed viewpoint inside a room, named by the wall it faces.
#[derive(Clone, Debug, Deserialize)]
pub struct Camera {
    pub room: i32,
    pub side: String,
}

pub struct Snapshot {
    pub id: Uuid,
    pub parent: Option<Uuid>,
    pub summary: String,
    pub design: Design,
    /// `plan`, `conversation`, `assistant` or `sample`.
    pub author: String,
    /// The person's own words when they asked for this change in the conversation.
    pub request: Option<String>,
    /// UTC, RFC 3339.
    pub created: String,
    /// The person chose to keep this option over the newest one.
    pub kept: bool,
    /// Cameras with a saved photograph, newest first.
    pub views: Vec<Camera>,
}

fn invalid(message: &str) -> DomainError {
    DomainError::business_rule(message, "INVALID_LAYOUT")
}

impl Room {
    fn check(&self) -> DomainResult<()> {
        if self.name.trim().is_empty()
            || self.name.chars().count() > 80
            || self.name.chars().any(char::is_control)
            || self.confidence > 100
        {
            return Err(invalid("Check the room names and confidence values."));
        }
        if !(0..=100_000).contains(&self.x)
            || !(0..=100_000).contains(&self.y)
            || !(400..=50_000).contains(&self.width)
            || !(400..=50_000).contains(&self.depth)
        {
            return Err(invalid("Check the room dimensions and plan scale."));
        }
        if self.openings.len() > 40 {
            return Err(invalid("Too many openings in a room."));
        }
        for (i, opening) in self.openings.iter().enumerate() {
            let span = match opening.side.as_str() {
                "north" | "south" => self.width,
                "east" | "west" => self.depth,
                _ => return Err(invalid("An opening has no matching wall.")),
            };
            if !matches!(opening.kind.as_str(), "window" | "door" | "passage")
                || !(100..=span).contains(&opening.width)
                || !(0..=span - opening.width).contains(&opening.offset)
            {
                return Err(invalid("An opening does not fit its wall."));
            }
            if self.openings[..i].iter().any(|other| {
                opening.side == other.side
                    && opening.offset < other.offset + other.width
                    && other.offset < opening.offset + opening.width
            }) {
                return Err(invalid("Openings cannot overlap."));
            }
        }
        Ok(())
    }
}
impl Layout {
    pub fn validate(&self) -> DomainResult<()> {
        if self.rooms.is_empty() || self.rooms.len() > 60 {
            return Err(invalid("Provide a plan with 1 to 60 rooms."));
        }
        if self.questions.len() > 20
            || self
                .questions
                .iter()
                .any(|q| q.trim().is_empty() || q.chars().count() > 300 || q.contains('\0'))
        {
            return Err(invalid("Check the plan questions."));
        }
        for (i, room) in self.rooms.iter().enumerate() {
            room.check()?;
            if self.rooms[..i].iter().any(|r| {
                room.x < r.x + r.width
                    && r.x < room.x + room.width
                    && room.y < r.y + r.depth
                    && r.y < room.y + room.depth
            }) {
                return Err(invalid(
                    "Rooms overlap. Check the floor plan before continuing.",
                ));
            }
        }
        Ok(())
    }
}

#[async_trait::async_trait]
pub trait DesignRepository: Send + Sync {
    async fn designs(&self, project: Uuid) -> DomainResult<Vec<Snapshot>>;
    async fn proposals(&self, project: Uuid) -> DomainResult<Vec<Snapshot>>;
    async fn decide(&self, project: Uuid, proposal: &str, accept: bool) -> DomainResult<Snapshot>;
    async fn propose(
        &self,
        project: Uuid,
        parent: Uuid,
        summary: &str,
        design: &Design,
        request: Option<&str>,
    ) -> DomainResult<Snapshot>;
    async fn keep(&self, project: Uuid, option: &str) -> DomainResult<()>;
    async fn save_design(
        &self,
        project: Uuid,
        parent: Option<Uuid>,
        summary: &str,
        design: &Design,
    ) -> DomainResult<Snapshot>;
}

#[cfg(test)]
mod tests {
    use super::*;
    fn example() -> Layout {
        Layout {
            rooms: vec![Room {
                name: "Kitchen".into(),
                x: 0,
                y: 0,
                width: 3500,
                depth: 2600,
                confidence: 90,
                openings: vec![Opening {
                    side: "north".into(),
                    kind: "door".into(),
                    offset: 0,
                    width: 800,
                }],
            }],
            estimated: true,
            questions: vec![],
        }
    }
    #[test]
    fn accepts_neighbors_but_rejects_intersections() {
        let mut layout = example();
        layout.rooms.push(layout.rooms[0].clone());
        assert!(layout.validate().is_err());
        layout.rooms[1].x = 3500;
        layout.validate().unwrap();
    }
    #[test]
    fn rejects_bad_dimensions_and_overlapping_openings() {
        let mut layout = example();
        layout.rooms[0].openings[0].offset = i32::MAX;
        assert!(layout.validate().is_err());
        layout.rooms[0].openings[0].offset = 0;
        let duplicate = layout.rooms[0].openings[0].clone();
        layout.rooms[0].openings.push(duplicate);
        assert!(layout.validate().is_err());
        layout.rooms[0].x = i32::MAX;
        assert!(layout.validate().is_err());
    }
}
mod edits;
mod reading;
mod review;
pub use crate::domains::design::edits::{Change, Pattern};
