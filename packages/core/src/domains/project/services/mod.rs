use crate::{DomainError, DomainResult};
use crate::{Project, ProjectDetails, ProjectRepository};
use uuid::Uuid;

pub struct ProjectService<R>(pub R);
fn key(value: &str) -> DomainResult<Uuid> {
    Uuid::parse_str(value)
        .map_err(|_| DomainError::validation("Invalid project ID.").with_field("id"))
}
impl<R: ProjectRepository> ProjectService<R> {
    pub async fn list(&self) -> DomainResult<Vec<Project>> {
        self.0.list().await
    }
    pub async fn get(&self, id: &str) -> DomainResult<Project> {
        self.0
            .get(key(id)?)
            .await?
            .ok_or_else(|| DomainError::not_found("Project", id))
    }
    pub async fn create(
        &self,
        id: Option<&str>,
        name: &str,
        context: &str,
    ) -> DomainResult<Project> {
        self.0
            .create(
                id.map(key).transpose()?,
                ProjectDetails::new(name, context)?,
            )
            .await
    }
    pub async fn update(
        &self,
        id: &str,
        name: &str,
        context: &str,
        original: Option<(&str, &str)>,
    ) -> DomainResult<Project> {
        let original = original
            .map(|(name, context)| ProjectDetails::new(name, context))
            .transpose()?;
        self.0
            .update(key(id)?, ProjectDetails::new(name, context)?, original)
            .await?
            .ok_or_else(|| DomainError::not_found("Project", id))
    }
    pub async fn set_archived(&self, id: &str, archived: bool) -> DomainResult<Project> {
        self.0
            .set_archived(key(id)?, archived)
            .await?
            .ok_or_else(|| DomainError::not_found("Project", id))
    }
    pub async fn delete(&self, id: &str) -> DomainResult<()> {
        if self.0.delete(key(id)?).await? {
            Ok(())
        } else {
            Err(DomainError::not_found("Project", id))
        }
    }
}

use crate::{Photo, PhotoRepository, Purpose};
fn photo_key(id: &str) -> DomainResult<Uuid> {
    Uuid::parse_str(id)
        .map_err(|_| DomainError::validation("Invalid photo ID.").with_field("photo"))
}
fn check_photo(content: &[u8]) -> DomainResult<()> {
    if content.is_empty() || content.len() > 12 * 1024 * 1024 {
        return Err(DomainError::validation(
            "The processed image must fit within 12 MiB.",
        ));
    }
    Ok(())
}

impl<R: ProjectRepository + PhotoRepository> ProjectService<R> {
    pub async fn photos(&self, project: &str) -> DomainResult<Vec<Photo>> {
        let home = self.get(project).await?;
        self.0.photos(home.id()).await
    }
    pub async fn attach(
        &self,
        project: &str,
        purpose: Purpose,
        content: Vec<u8>,
    ) -> DomainResult<Photo> {
        check_photo(&content)?;
        self.0
            .attach(key(project)?, purpose, content)
            .await?
            .ok_or_else(|| DomainError::not_found("Project", project))
    }
    pub async fn replace_plan(
        &self,
        project: &str,
        previous: &str,
        content: Vec<u8>,
    ) -> DomainResult<Photo> {
        check_photo(&content)?;
        self.0
            .replace_plan(key(project)?, photo_key(previous)?, content)
            .await?
            .ok_or_else(|| DomainError::not_found("Floor plan", previous))
    }

    pub async fn content(&self, project: &str, id: &str) -> DomainResult<Vec<u8>> {
        self.0
            .content(key(project)?, photo_key(id)?)
            .await?
            .ok_or_else(|| DomainError::not_found("Photo", id))
    }
    pub async fn remove(&self, project: &str, id: &str) -> DomainResult<()> {
        if self.0.remove(key(project)?, photo_key(id)?).await? {
            Ok(())
        } else {
            Err(DomainError::not_found("Photo", id))
        }
    }
}
