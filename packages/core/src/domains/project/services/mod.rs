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
    pub async fn delete(&self, id: &str) -> DomainResult<()> {
        if self.0.delete(key(id)?).await? {
            Ok(())
        } else {
            Err(DomainError::not_found("Project", id))
        }
    }
}
