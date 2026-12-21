//! Conservative repairs for slight rounding errors in plan readings.
use crate::{DomainError, DomainResult, Layout, Opening, Room};

const TOLERANCE: i32 = 25;

fn overlap(a: i32, width: i32, b: i32, other: i32) -> i32 {
    (a + width).min(b + other) - a.max(b)
}

/// Move only a far edge. Keeping the origin fixed preserves opening offsets.
/// Room bounds are checked before any arithmetic, and checked again afterward.
fn snap(edge: i32, neighbors: impl Iterator<Item = i32>) -> i32 {
    let mut nearby = neighbors.filter(|other| (edge - other).abs() <= TOLERANCE);
    if let Some(first) = nearby.next()
        && nearby.all(|other| other == first)
    {
        first
    } else {
        edge
    }
}

fn align(room: &mut Room, others: &[Room]) -> bool {
    let right = room.x + room.width;
    let bottom = room.y + room.depth;
    let x = snap(
        right,
        others
            .iter()
            .filter(|r| overlap(room.y, room.depth, r.y, r.depth) >= 400)
            .map(|r| r.x),
    );
    let y = snap(
        bottom,
        others
            .iter()
            .filter(|r| overlap(room.x, room.width, r.x, r.width) >= 400)
            .map(|r| r.y),
    );
    room.width = x - room.x;
    room.depth = y - room.y;
    right != x || bottom != y
}

fn mirror(room: &Room, mark: &Opening, other: &Room) -> Option<Opening> {
    let (side, origin, span) = match mark.side.as_str() {
        "south" if room.y + room.depth == other.y => ("north", room.x - other.x, other.width),
        "north" if other.y + other.depth == room.y => ("south", room.x - other.x, other.width),
        "east" if room.x + room.width == other.x => ("west", room.y - other.y, other.depth),
        "west" if other.x + other.width == room.x => ("east", room.y - other.y, other.depth),
        _ => return None,
    };
    let offset = origin + mark.offset;
    if offset < 0 || offset + mark.width > span {
        return None;
    }
    Some(Opening {
        side: side.into(),
        kind: mark.kind.clone(),
        width: mark.width,
        offset,
    })
}

impl Layout {
    /// Normalize machine readings only. Never silently resolve ambiguous
    /// conflicts or promote confidence after snapping a wall.
    pub fn reconcile(&mut self) -> DomainResult<()> {
        if self.rooms.len() > 60 {
            return self.validate();
        }
        for room in &self.rooms {
            room.check()?;
        }
        let mut adjusted = false;
        let original = self.rooms.clone();
        for room in &mut self.rooms {
            adjusted |= align(room, &original);
        }
        self.validate()?;
        let aligned = self.rooms.clone();
        for room in &aligned {
            for mark in &room.openings {
                for other in &mut self.rooms {
                    let Some(face) = mirror(room, mark, other) else {
                        continue;
                    };
                    if other.openings.iter().any(|o| {
                        o.side == face.side
                            && o.kind == face.kind
                            && o.width == face.width
                            && o.offset == face.offset
                    }) {
                        continue;
                    }
                    if other.openings.len() >= 40
                        || other.openings.iter().any(|o| {
                            o.side == face.side
                                && overlap(o.offset, o.width, face.offset, face.width) > 0
                        })
                    {
                        return Err(DomainError::business_rule(
                            "The two sides of a shared opening disagree. Check the original plan.",
                            "INVALID_LAYOUT",
                        ));
                    }
                    other.openings.push(face);
                    adjusted = true;
                }
            }
        }
        if adjusted {
            let question = "Do the joined walls and shared openings match the plan?";
            if !self.questions.iter().any(|q| q == question) {
                self.questions.push(question.into());
            }
        }
        self.validate()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Design, PlanReview};

    fn sample() -> Layout {
        let room = Room {
            name: "Bedroom".into(),
            x: 0,
            y: 0,
            width: 3000,
            depth: 4000,
            confidence: 98,
            openings: vec![],
        };
        let kitchen = Room {
            name: "Kitchen".into(),
            x: 2990,
            y: 500,
            depth: 3000,
            ..room.clone()
        };
        let mut layout = Layout {
            rooms: vec![room, kitchen],
            estimated: false,
            questions: vec![],
        };
        layout.rooms[0].openings.push(Opening {
            kind: "door".into(),
            side: "east".into(),
            offset: 800,
            width: 900,
        });
        layout
    }

    #[test]
    fn joins_small_gaps_and_reflects_openings_relative_to_the_second_origin() {
        let mut layout = sample();
        layout.reconcile().unwrap();
        assert_eq!(layout.rooms[0].width, 2990);
        let opening = &layout.rooms[1].openings[0];
        assert_eq!(
            (&*opening.side, opening.offset, opening.width),
            ("west", 300, 900)
        );
        assert_eq!(layout.questions.len(), 1);
        layout.reconcile().unwrap();
        assert_eq!(layout.rooms[1].openings.len(), 1);
        assert_eq!(layout.questions.len(), 1);
    }

    #[test]
    fn refuses_contradictions_and_out_of_bounds_dimensions() {
        let mut layout = sample();
        layout.rooms[1].openings.push(Opening {
            kind: "window".into(),
            side: "west".into(),
            offset: 300,
            width: 900,
        });
        assert!(layout.reconcile().is_err());
        for x in [i32::MIN, 1000, 2974, i32::MAX] {
            let mut layout = sample();
            layout.rooms[1].x = x;
            assert!(layout.reconcile().is_err());
        }
    }

    #[test]
    fn accepting_a_guess_keeps_the_uncertainty_visible() {
        let mut design = Design {
            source: "vision".into(),
            layout: sample(),
            review: None,
            changes: vec![],
        };
        design.layout.reconcile().unwrap();
        assert!(design.require_reviewed().is_err());
        design.layout.questions.clear();
        assert!(design.require_reviewed().is_ok());
        design.layout.estimated = true;
        assert!(design.require_reviewed().is_err());
        design.layout.estimated = false;
        design.layout.rooms[0].confidence = 60;
        assert!(design.require_reviewed().is_err());
        design.review = Some(PlanReview {
            original: Some("source".into()),
            photo: None,
            answers: vec![],
        });
        assert!(design.require_reviewed().is_ok());
        assert_eq!(design.layout.rooms[0].confidence, 60);
    }
}
