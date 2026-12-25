use crate::DomainResult;
use crate::{Project, ProjectDetails};
use uuid::Uuid;

/// Each repository is scoped to one caller, including reads by ID.
#[async_trait::async_trait]
pub trait ProjectRepository: Send + Sync {
    async fn covers(&self) -> DomainResult<Vec<ProjectCover>>;
    async fn list(&self) -> DomainResult<Vec<Project>>;
    async fn get(&self, id: Uuid) -> DomainResult<Option<Project>>;
    async fn create(&self, id: Option<Uuid>, details: ProjectDetails) -> DomainResult<Project>;
    async fn update(
        &self,
        id: Uuid,
        details: ProjectDetails,
        original: Option<ProjectDetails>,
    ) -> DomainResult<Option<Project>>;
    async fn set_archived(&self, id: Uuid, archived: bool) -> DomainResult<Option<Project>>;
    async fn delete(&self, id: Uuid) -> DomainResult<bool>;
}

use crate::{Photo, Purpose};
#[async_trait::async_trait]
pub trait PhotoRepository: Send + Sync {
    async fn photos(&self, project: Uuid) -> DomainResult<Vec<Photo>>;
    async fn attach(
        &self,
        project: Uuid,
        purpose: Purpose,
        content: Vec<u8>,
    ) -> DomainResult<Option<Photo>>;
    async fn replace_plan(
        &self,
        project: Uuid,
        previous: Uuid,
        content: Vec<u8>,
    ) -> DomainResult<Option<Photo>>;
    async fn content(&self, project: Uuid, photo: Uuid) -> DomainResult<Option<Vec<u8>>>;
    async fn remove(&self, project: Uuid, photo: Uuid) -> DomainResult<bool>;
}

/// A gallery projection excludes image contents, notes and pending proposals.
pub struct ProjectCover {
    pub id: Uuid,
    pub cover_photo: Option<Uuid>,
    pub saved_view: Option<SavedCamera>,
    pub has_plan: bool,
    pub option_count: i32,
    /// Assumptions of the current option that nobody has checked yet.
    pub open_notes: usize,
    /// Last change to the home, its options or its kept option. UTC, RFC 3339.
    pub updated: String,
    pub rooms: Vec<crate::Room>,
}

#[derive(serde::Deserialize)]
pub struct SavedCamera {
    pub option: String,
    pub room: i32,
    pub side: String,
}
