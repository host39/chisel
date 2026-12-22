//! Checking a plan reading: the answers a person gives and the independent layout they accept.
use crate::{Design, DomainError, DomainResult, Layout, PlanReview};
use uuid::Uuid;

/// One for every note a plan can have, 60 rooms, 20 questions and the scale, and some to spare.
const MAX_ANSWERS: usize = 100;

fn check(answers: &[String]) -> DomainResult<()> {
    if answers.len() > MAX_ANSWERS
        || answers
            .iter()
            .any(|a| a.trim().is_empty() || a.chars().count() > 1000 || a.contains('\0'))
    {
        return Err(DomainError::validation(
            "Use up to 100 answers of 1 to 1,000 characters each.",
        ));
    }
    Ok(())
}

impl Design {
    /// The review of the original plan `id` with `answers` added to the earlier ones.
    pub fn evidence(
        &self,
        id: Uuid,
        parent: Option<Uuid>,
        answers: Vec<String>,
    ) -> DomainResult<PlanReview> {
        if parent.is_some() || !self.changes.is_empty() {
            return Err(DomainError::validation(
                "Choose the original floor plan before correcting it.",
            ));
        }
        let previous = self.review.as_ref();
        let mut review = PlanReview {
            photo: previous.and_then(|r| r.photo.clone()),
            original: Some(id.to_string()),
            answers: previous.map(|r| r.answers.clone()).unwrap_or_default(),
        };
        review.answers.extend(answers);
        check(&review.answers)?;
        Ok(review)
    }

    /// The accepted layout of the original plan `id` and what to call it. A correction comes with
    /// the answers behind it, and accepting the reading as it is comes with neither.
    pub fn confirmed(
        mut self,
        id: Uuid,
        parent: Option<Uuid>,
        layout: Option<Layout>,
        answers: Vec<String>,
    ) -> DomainResult<(Self, &'static str)> {
        if layout.is_some() == answers.is_empty() {
            return Err(DomainError::validation(
                "Confirm the original reading or include the correction and its answers.",
            ));
        }
        self.review = Some(self.evidence(id, parent, answers)?);
        let summary = match layout {
            Some(layout) => {
                self.layout = layout;
                "Corrected floor plan"
            }
            None => "Accepted floor plan assumptions",
        };
        self.layout.validate()?;
        Ok((self, summary))
    }

    /// Everything a stored design must hold, for one that comes back from a device.
    pub fn validate(&self) -> DomainResult<()> {
        self.layout.validate()?;
        self.check_changes()?;
        if self.source.is_empty() || self.source.len() > 40 {
            return Err(DomainError::validation(
                "Check where this design came from.",
            ));
        }
        self.review
            .as_ref()
            .map_or(Ok(()), |review| check(&review.answers))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plan() -> Design {
        serde_json::from_str(
            r#"{"source":"vision","layout":{"estimated":true,"questions":["Where is north?"],
            "rooms":[{"name":"Study","x":0,"y":0,"width":4000,"depth":3000,"confidence":90,"openings":[]}]}}"#,
        )
        .unwrap()
    }

    #[test]
    fn a_decision_needs_a_correction_with_answers_or_neither() {
        let (id, answers) = (Uuid::nil(), vec!["North is up".to_owned()]);
        let layout = plan().layout;
        assert!(plan().confirmed(id, None, None, answers.clone()).is_err());
        assert!(
            plan()
                .confirmed(id, None, Some(layout.clone()), vec![])
                .is_err()
        );
        assert!(plan().confirmed(id, Some(id), None, vec![]).is_err());
        let (accepted, _) = plan().confirmed(id, None, None, vec![]).unwrap();
        assert_eq!(accepted.open_notes(), 0);
        let (corrected, summary) = plan().confirmed(id, None, Some(layout), answers).unwrap();
        assert_eq!(summary, "Corrected floor plan");
        assert_eq!(corrected.review.unwrap().answers, ["North is up"]);
    }

    #[test]
    fn a_design_from_a_device_is_checked_like_a_new_one() {
        assert!(plan().validate().is_ok());
        let mut design = plan();
        design.layout.rooms[0].width = 1;
        assert!(design.validate().is_err());
        let mut design = plan();
        design.changes.push(
            serde_json::from_str(
                r##"{"room":4,"kind":"finish","side":"north","color":"#ffffff"}"##,
            )
            .unwrap(),
        );
        assert!(design.validate().is_err());
        design.changes[0].room = 0;
        assert!(design.validate().is_ok());
        design.changes[0].color = "url(x)".into();
        assert!(design.validate().is_err());
    }
}
