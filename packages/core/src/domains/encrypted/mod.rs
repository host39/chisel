//! Encrypted accounts. The server keeps sealed records it cannot read, and moves whole homes
//! between plaintext and sealed only while an account turns encryption on or off.
use std::fmt;

use uuid::Uuid;

use crate::{Design, DomainError, DomainResult, ProjectDetails, Purpose};

const MAX_SEALED: usize = 1024 * 1024;
/// The largest photo and the chunk tags around it.
const MAX_FILE: usize = 13 * 1024 * 1024;

fn invalid() -> DomainError {
    DomainError::validation("Check the encrypted record.")
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Kind {
    Home,
    Option,
    Photo,
    View,
}

impl Kind {
    pub fn parse(value: &str) -> DomainResult<Self> {
        match value {
            "home" => Ok(Self::Home),
            "option" => Ok(Self::Option),
            "photo" => Ok(Self::Photo),
            "view" => Ok(Self::View),
            _ => Err(invalid()),
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Home => "home",
            Self::Option => "option",
            Self::Photo => "photo",
            Self::View => "view",
        }
    }
}

/// A record as the device sealed it. Everything a person wrote or drew is inside `sealed` and
/// `file`.
pub struct SealedRecord {
    id: Uuid,
    home: Uuid,
    kind: Kind,
    kid: String,
    sealed: String,
    file: Option<Vec<u8>>,
}

impl SealedRecord {
    pub fn new(
        id: Uuid,
        home: Uuid,
        kind: Kind,
        kid: String,
        sealed: String,
        file: Option<Vec<u8>>,
    ) -> DomainResult<Self> {
        let picture = matches!(kind, Kind::Photo | Kind::View);
        if (kind == Kind::Home) != (id == home)
            || kid.is_empty()
            || kid.len() > 100
            || !(1..=MAX_SEALED).contains(&sealed.len())
            || !sealed.is_ascii()
            || sealed.contains('\0')
            || file.is_some() != picture
            || file
                .as_ref()
                .is_some_and(|f| !(1..=MAX_FILE).contains(&f.len()))
        {
            return Err(invalid());
        }
        Ok(Self {
            id,
            home,
            kind,
            kid,
            sealed,
            file,
        })
    }

    pub fn id(&self) -> Uuid {
        self.id
    }
    pub fn home(&self) -> Uuid {
        self.home
    }
    pub fn kind(&self) -> Kind {
        self.kind
    }
    pub fn kid(&self) -> &str {
        &self.kid
    }
    pub fn sealed(&self) -> &str {
        &self.sealed
    }
    pub fn file(&self) -> Option<&[u8]> {
        self.file.as_deref()
    }
}

/// What a device needs to know before it reads anything.
pub struct RecordHead {
    pub id: Uuid,
    pub home: Uuid,
    pub kind: Kind,
    pub version: i32,
    pub kid: String,
}

/// Turning encryption off. The sealed records do not change from its start until its end.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Ending {
    /// Homes are being written back in plaintext.
    Copying,
    /// Every record has its plaintext copy, so the vault may go.
    Copied,
}

/// One part of a home in plaintext, on its way to or from the device.
pub enum HomePart {
    Home {
        details: ProjectDetails,
        archived: bool,
        updated: String,
    },
    Option(Box<OptionPart>),
    Photo {
        purpose: Purpose,
        created: String,
    },
    View(ViewPart),
}

pub struct OptionPart {
    pub parent: Option<Uuid>,
    pub author: String,
    pub summary: String,
    pub request: Option<String>,
    pub created: String,
    pub pending: bool,
    pub kept: bool,
    pub design: Design,
}

pub struct ViewPart {
    pub option: Uuid,
    pub room: i32,
    pub side: String,
    pub provider: String,
    pub requested_model: String,
    pub served_model: Option<String>,
    pub created: String,
}

/// Names only the kind: what is inside is private.
impl fmt::Debug for HomePart {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(self.kind().label())
    }
}

impl HomePart {
    pub fn kind(&self) -> Kind {
        match self {
            Self::Home { .. } => Kind::Home,
            Self::Option(_) => Kind::Option,
            Self::Photo { .. } => Kind::Photo,
            Self::View(_) => Kind::View,
        }
    }

    /// The rules a new home follows, for one that comes back from a device. The database checks
    /// the rest: authors, sides, lengths and that each part belongs to the home.
    pub fn validate(&self, file: Option<&[u8]>) -> DomainResult<()> {
        let refused = || DomainError::validation("Check the home that is written back.");
        if file.is_some() != matches!(self.kind(), Kind::Photo | Kind::View) {
            return Err(refused());
        }
        let (created, texts) = match self {
            Self::Home { updated, .. } => (updated, vec![]),
            Self::Option(option) => {
                option.design.validate()?;
                (
                    &option.created,
                    vec![Some(&option.summary), option.request.as_ref()],
                )
            }
            Self::Photo { created, .. } => (created, vec![]),
            Self::View(view) => (
                &view.created,
                vec![
                    Some(&view.provider),
                    Some(&view.requested_model),
                    view.served_model.as_ref(),
                ],
            ),
        };
        // Postgres would also read words such as `now` and `infinity`.
        let utc = created.len() <= 40
            && created.starts_with(|c: char| c.is_ascii_digit())
            && created.ends_with('Z');
        if !utc
            || texts
                .into_iter()
                .flatten()
                .any(|text| text.chars().count() > 2000 || text.contains('\0'))
        {
            return Err(refused());
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_carry_a_picture_only_where_one_belongs() {
        let home = Uuid::from_u128(1);
        let record = |id, kind, file| {
            SealedRecord::new(id, home, kind, "kid".into(), "AAAA".into(), file).is_ok()
        };
        assert!(record(home, Kind::Home, None));
        assert!(!record(home, Kind::Option, None));
        let other = Uuid::from_u128(2);
        assert!(!record(other, Kind::Home, None));
        assert!(record(other, Kind::Option, None));
        assert!(!record(other, Kind::Option, Some(vec![1])));
        assert!(record(other, Kind::Photo, Some(vec![1])));
        assert!(!record(other, Kind::View, None));
        assert!(!record(other, Kind::View, Some(vec![])));
        assert!(!record(other, Kind::Photo, Some(vec![0; MAX_FILE + 1])));
    }

    #[test]
    fn a_copy_needs_a_real_time_and_its_picture() {
        let photo = |created: &str| HomePart::Photo {
            purpose: Purpose::Plan,
            created: created.into(),
        };
        let time = "2026-12-22T10:00:00.000001Z";
        assert!(photo(time).validate(Some(&[1])).is_ok());
        assert!(photo(time).validate(None).is_err());
        assert!(photo("infinity").validate(Some(&[1])).is_err());
    }
}
