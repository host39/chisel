use crate::{Design, DomainError, DomainResult, Room, WINDOW_SILL_HEIGHT};
use serde::{Deserialize, Serialize};

/// Repeatable two-tone finishes. The period is the same in both renderers.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Pattern {
    Stripes,
    Tile,
    Checker,
    Trellis,
}

impl Pattern {
    pub fn label(self) -> &'static str {
        match self {
            Self::Stripes => "stripes",
            Self::Tile => "tile",
            Self::Checker => "checker",
            Self::Trellis => "trellis",
        }
    }
}

const MAX_CHANGES: usize = 100;

fn paint(color: &str) -> bool {
    color.len() == 7 && color.starts_with('#') && color[1..].bytes().all(|b| b.is_ascii_hexdigit())
}

/// The receiver assigns the room and reference. Model responses cannot change either.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Change {
    #[serde(default)]
    pub room: usize,
    pub kind: String,
    pub side: String,
    pub color: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pattern: Option<Pattern>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accent: Option<String>,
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
    pub fn summary(&self, room: &str) -> String {
        match (self.pattern, &self.accent) {
            (Some(pattern), Some(accent)) => format!(
                "{room} · {} {} · {} and {accent}",
                self.side,
                pattern.label(),
                self.color
            ),
            _ => format!("{room} · {} {} {}", self.side, self.kind, self.color),
        }
    }

    fn check(&self, room: &Room) -> DomainResult<()> {
        if !paint(&self.color) {
            return Err(invalid("Use a six-digit paint color."));
        }
        match (self.pattern, &self.accent) {
            (None, None) => {}
            (Some(_), Some(accent))
                if self.kind == "finish"
                    && paint(accent)
                    && !accent.eq_ignore_ascii_case(&self.color) => {}
            _ => {
                return Err(invalid(
                    "Patterned walls and floors need two different six-digit colors.",
                ));
            }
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
            "sink" | "art" | "cabinet" | "sofa" | "bed" | "plant" | "table" | "lamp" | "vase"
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
                && (o.kind != "window"
                    || self.height > WINDOW_SILL_HEIGHT - 50
                    || self.kind == "art")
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
    fn elevation(&self) -> (i32, i32) {
        match self.kind.as_str() {
            "art" => (1400 - (self.height + 1) / 2, 1400 + (self.height + 1) / 2),
            "sink" => (0, self.height + 185),
            _ => (0, self.height),
        }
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
    pub(super) fn check_changes(&self) -> DomainResult<()> {
        if self.changes.len() > MAX_CHANGES {
            return Err(invalid("This design has reached its object limit."));
        }
        for change in &self.changes {
            let room = self.layout.rooms.get(change.room);
            change.check(room.ok_or_else(|| invalid("Choose a room in this design."))?)?;
        }
        Ok(())
    }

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
                let (low, high) = change.elevation();
                let (base, top) = other.elevation();
                if low >= top || high <= base {
                    continue;
                }
                let [a, b, c, d] = other.footprint(room);
                if x < c && right > a && y < d && bottom > b {
                    return Err(invalid("Another object occupies that spot."));
                }
            }
        }
        if next.changes.len() >= MAX_CHANGES {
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
            pattern: None,
            accent: None,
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
        let mut art = Change {
            side: "north".into(),
            kind: "art".into(),
            height: 600,
            depth: 40,
            ..change.clone()
        };
        assert!(with_sink.edited(art.clone()).is_ok());
        art.height = 1200;
        assert!(with_sink.edited(art).is_err());
        change.side = "floor".into();
        change.pattern = Some(Pattern::Checker);
        assert!(original.edited(change.clone()).is_err());
        change.accent = Some("#9B5632".into());
        assert!(original.edited(change.clone()).is_err());
        change.accent = Some("url(bad)".into());
        assert!(original.edited(change.clone()).is_err());
        change.accent = Some("#ddf0ff".into());
        let patterned = original.edited(change.clone()).unwrap();
        assert_eq!(patterned.changes[0].pattern, Some(Pattern::Checker));
        change.pattern = Some(Pattern::Tile);
        let tiled = patterned.edited(change.clone()).unwrap();
        assert_eq!(tiled.changes.len(), 1);
        assert_eq!(tiled.changes[0].pattern, Some(Pattern::Tile));
        assert_eq!(patterned.changes[0].pattern, Some(Pattern::Checker));
        change.kind = "art".into();
        change.side = "north".into();
        assert!(original.edited(change.clone()).is_err());
        change.pattern = None;
        change.accent = None;
        change.room = 9;
        assert!(original.edited(change).is_err());
    }
}
