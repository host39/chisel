use crate::{Design, DomainError, DomainResult, Room};
use serde::{Deserialize, Serialize};

/// The receiver assigns the room and reference. Model responses cannot change either.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Change {
    #[serde(default)]
    pub room: usize,
    pub kind: String,
    pub side: String,
    pub color: String,
    #[serde(default)]
    pub width: i32,
    #[serde(default)]
    pub depth: i32,
    #[serde(default)]
    pub height: i32,
    #[serde(default)]
    pub offset: i32,
    #[serde(default)]
    pub reference: Option<String>,
    #[serde(default)]
    pub crop: Option<[u16; 4]>,
}

fn invalid(message: &str) -> DomainError {
    DomainError::business_rule(message, "INVALID_EDIT")
}
impl Change {
    fn check(&self, room: &Room) -> DomainResult<()> {
        if self.color.len() != 7
            || !self.color.starts_with('#')
            || !self.color[1..].bytes().all(|b| b.is_ascii_hexdigit())
        {
            return Err(invalid("Use a six-digit paint color."));
        }
        let (span, across) = match self.side.as_str() {
            "north" | "south" => (room.width, room.depth),
            "east" | "west" => (room.depth, room.width),
            "floor" if self.kind == "finish" => return Ok(()),
            _ => return Err(invalid("Choose an existing wall or floor.")),
        };
        if self.kind == "finish" {
            return Ok(());
        }
        if !matches!(
            self.kind.as_str(),
            "sink" | "art" | "cabinet" | "sofa" | "bed" | "plant" | "table"
        ) {
            return Err(invalid("This object is not supported."));
        }
        if !(50..=span - 160).contains(&self.width)
            || !(10..=across - 160).contains(&self.depth)
            || !(50..=2500).contains(&self.height)
            || !(80..=span - 80 - self.width).contains(&self.offset)
        {
            return Err(invalid("The object does not fit along this wall."));
        }
        if self.kind == "sink"
            && (!(300..=1500).contains(&self.width) || !(200..=850).contains(&self.depth))
        {
            return Err(invalid("Check the sink dimensions."));
        }
        if room.openings.iter().any(|o| {
            o.side == self.side
                && o.offset < self.offset + self.width
                && self.offset < o.offset + o.width
                && (o.kind != "window" || self.height > 850 || self.kind == "art")
        }) {
            return Err(invalid("This placement would block an opening."));
        }
        if let Some([x, y, w, h]) = self.crop
            && (w == 0
                || h == 0
                || u32::from(x) + u32::from(w) > 1000
                || u32::from(y) + u32::from(h) > 1000)
        {
            return Err(invalid("The crop is outside the reference image."));
        }
        Ok(())
    }
    fn footprint(&self, room: &Room) -> [i32; 4] {
        let (a, b) = (self.offset, self.offset + self.width);
        match self.side.as_str() {
            "north" => [a, 64, b, 64 + self.depth],
            "south" => [a, room.depth - 64 - self.depth, b, room.depth - 64],
            "east" => [room.width - 64 - self.depth, a, room.width - 64, b],
            _ => [64, a, 64 + self.depth, b],
        }
    }
}

impl Design {
    pub fn edited(&self, change: Change) -> DomainResult<Self> {
        self.require_reviewed()?;
        let room = self
            .layout
            .rooms
            .get(change.room)
            .ok_or_else(|| invalid("Choose a room in this design."))?;
        change.check(room)?;
        let mut next = self.clone();
        next.changes.retain(|c| {
            !(c.room == change.room
                && c.kind == change.kind
                && c.side == change.side
                && (c.kind == "finish" || c.offset == change.offset))
        });
        if change.kind != "finish" {
            let [x, y, right, bottom] = change.footprint(room);
            for other in next
                .changes
                .iter()
                .filter(|c| c.room == change.room && c.kind != "finish")
            {
                let [a, b, c, d] = other.footprint(room);
                if x < c && right > a && y < d && bottom > b {
                    return Err(invalid("Another object occupies that spot."));
                }
            }
        }
        if next.changes.len() >= 100 {
            return Err(invalid("This design has reached its object limit."));
        }
        next.changes.push(change);
        Ok(next)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Layout, Opening};
    #[test]
    fn edits_are_local_and_must_fit() {
        let original = Design {
            review: None,
            source: "vector".into(),
            changes: vec![],
            layout: Layout {
                estimated: false,
                questions: vec![],
                rooms: vec![Room {
                    name: "Bath".into(),
                    x: 0,
                    y: 0,
                    width: 2600,
                    depth: 2900,
                    confidence: 100,
                    openings: vec![Opening {
                        side: "south".into(),
                        kind: "door".into(),
                        offset: 500,
                        width: 800,
                    }],
                }],
            },
        };
        let mut change = Change {
            room: 0,
            kind: "sink".into(),
            side: "north".into(),
            width: 576,
            depth: 454,
            height: 800,
            offset: 500,
            color: "#eeeeee".into(),
            reference: None,
            crop: None,
        };
        let mut uncertain = original.clone();
        uncertain.layout.estimated = true;
        assert!(uncertain.edited(change.clone()).is_err());
        uncertain.layout.estimated = false;
        uncertain.layout.questions.push("Where is the door?".into());
        assert!(uncertain.edited(change.clone()).is_err());
        let with_sink = original.edited(change.clone()).unwrap();
        assert!(original.changes.is_empty());
        change.offset += 10;
        assert!(with_sink.edited(change.clone()).is_err());
        change.side = "south".into();
        assert!(original.edited(change.clone()).is_err());
        change.kind = "finish".into();
        let painted = with_sink.edited(change.clone()).unwrap();
        change.color = "#9b5632".into();
        let repainted = painted.edited(change.clone()).unwrap();
        assert_eq!(repainted.changes.len(), 2);
        assert_eq!(painted.changes[1].color, "#eeeeee");
        change.room = 9;
        assert!(original.edited(change).is_err());
    }
}
