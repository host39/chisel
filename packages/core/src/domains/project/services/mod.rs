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
    pub async fn create(&self, name: &str, context: &str) -> DomainResult<Project> {
        self.0.create(ProjectDetails::new(name, context)?).await
    }
    pub async fn update(&self, id: &str, name: &str, context: &str) -> DomainResult<Project> {
        self.0
            .update(key(id)?, ProjectDetails::new(name, context)?)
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
        if content.is_empty() || content.len() > 12 * 1024 * 1024 {
            return Err(DomainError::validation(
                "The processed image must fit within 12 MiB.",
            ));
        }
        self.0
            .attach(key(project)?, purpose, content)
            .await?
            .ok_or_else(|| DomainError::not_found("Project", project))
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
