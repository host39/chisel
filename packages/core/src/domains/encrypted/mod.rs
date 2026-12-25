//! Envelope metadata for all homes and their attachments.

use uuid::Uuid;

use crate::{DomainError, DomainResult};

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
}
