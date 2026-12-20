use crate::DomainResult;
use crate::{Project, ProjectDetails};
use uuid::Uuid;

/// Each repository is scoped to one caller, including reads by ID.
#[async_trait::async_trait]
pub trait ProjectRepository: Send + Sync {
    async fn list(&self) -> DomainResult<Vec<Project>>;
    async fn get(&self, id: Uuid) -> DomainResult<Option<Project>>;
    async fn create(&self, details: ProjectDetails) -> DomainResult<Project>;
    async fn update(&self, id: Uuid, details: ProjectDetails) -> DomainResult<Option<Project>>;
    async fn delete(&self, id: Uuid) -> DomainResult<bool>;
}
