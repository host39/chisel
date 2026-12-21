use crate::{DomainError, DomainResult};
use uuid::Uuid;

#[derive(Debug, Clone)]
pub struct ProjectDetails {
    name: String,
    context: String,
}
impl ProjectDetails {
    pub fn new(name: &str, context: &str) -> DomainResult<Self> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 100 || name.chars().any(char::is_control) {
            return Err(
                DomainError::validation("Use a project name of 1 to 100 characters.")
                    .with_field("name"),
            );
        }
        if context.chars().count() > 4000 || context.contains('\0') {
            return Err(
                DomainError::validation("Use up to 4,000 characters for project notes.")
                    .with_field("context"),
            );
        }
        Ok(Self {
            name: name.to_owned(),
            context: context.trim().to_owned(),
        })
    }
    pub fn name(&self) -> &str {
        &self.name
    }
    pub fn context(&self) -> &str {
        &self.context
    }
}

#[derive(Debug)]
pub struct Project {
    id: Uuid,
    details: ProjectDetails,
    archived: bool,
}
impl Project {
    pub fn restore(id: Uuid, details: ProjectDetails, archived: bool) -> Self {
        Self {
            id,
            details,
            archived,
        }
    }
    pub fn archived(&self) -> bool {
        self.archived
    }
    pub fn id(&self) -> Uuid {
        self.id
    }
    pub fn details(&self) -> &ProjectDetails {
        &self.details
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_text_before_storage() {
        for name in [" ", "bad\nname", &"a".repeat(101)] {
            assert!(ProjectDetails::new(name, "").is_err());
        }
        for notes in ["\0", &"x".repeat(4001)] {
            assert!(ProjectDetails::new("Flat", notes).is_err());
        }
        let details = ProjectDetails::new("  ಬೆಂಗಳೂರು  ", "  Balcony\nEast  ").unwrap();
        assert_eq!(details.name(), "ಬೆಂಗಳೂರು");
        assert_eq!(details.context(), "Balcony\nEast");
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Purpose {
    Plan,
    Reference,
}
impl Purpose {
    pub fn parse(value: &str) -> DomainResult<Self> {
        match value {
            "plan" => Ok(Self::Plan),
            "reference" => Ok(Self::Reference),
            _ => {
                Err(DomainError::validation("Choose a plan or reference photo.")
                    .with_field("purpose"))
            }
        }
    }
    pub fn label(self) -> &'static str {
        match self {
            Self::Plan => "plan",
            Self::Reference => "reference",
        }
    }
}

#[derive(Debug)]
pub struct Photo {
    pub id: Uuid,
    pub purpose: Purpose,
}
