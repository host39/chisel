use chisel_core::{Design, DomainError, DomainResult, Project, ProjectDetails};
use sqlx::types::Json;
use uuid::Uuid;

use crate::repositories::SqlxProjects;

/// Embedded examples only. The application validates the layout and names each camera.
pub struct SampleOption {
    pub summary: &'static str,
    pub design: Design,
    pub north_views: [(i32, &'static [u8]); 2],
}

impl SampleOption {
    /// Named as the maker of the bundled views.
    pub const PROVIDER: &'static str = "Built-in example";
    pub const MODEL: &'static str = "Pre-rendered";
}

fn failed(error: sqlx::Error) -> DomainError {
    DomainError::internal("database.projects.sample.failed", error)
}

impl SqlxProjects {
    /// All foreign keys come from rows created in this transaction. No caller
    /// supplies an owner, project, parent or photo ID.
    pub async fn create_sample(
        &self,
        details: ProjectDetails,
        options: [SampleOption; 2],
        reference: &[u8],
    ) -> DomainResult<Project> {
        let mut tx = self.pool.begin().await.map_err(failed)?;
        let project = sqlx::query_scalar::<_, Uuid>(
            "INSERT INTO projects(owner_id,name,context) VALUES ($1,$2,$3) RETURNING id",
        )
        .bind(self.owner)
        .bind(details.name())
        .bind(details.context())
        .fetch_one(&mut *tx)
        .await
        .map_err(failed)?;

        let mut parent = None;
        for option in options {
            // now() is identical throughout a transaction. Preserve insertion
            // order for the option rail and the latest saved cover camera.
            let id = sqlx::query_scalar::<_, Uuid>(
                "INSERT INTO design_options(project_id,parent_id,summary,model,author,created_at)
                 VALUES ($1,$2,$3,$4,'sample',statement_timestamp()) RETURNING id",
            )
            .bind(project)
            .bind(parent)
            .bind(option.summary)
            .bind(Json(option.design))
            .fetch_one(&mut *tx)
            .await
            .map_err(failed)?;
            parent = Some(id);
            for (room, content) in option.north_views {
                sqlx::query(
                    "INSERT INTO room_views(option_id,room,side,provider,requested_model,content,created_at)
                     VALUES ($1,$2,'north',$4,$5,$3,statement_timestamp())",
                )
                .bind(id)
                .bind(room)
                .bind(content)
                .bind(SampleOption::PROVIDER)
                .bind(SampleOption::MODEL)
                .execute(&mut *tx)
                .await
                .map_err(failed)?;
            }
        }
        sqlx::query("INSERT INTO photos(project_id,purpose,content) VALUES ($1,'reference',$2)")
            .bind(project)
            .bind(reference)
            .execute(&mut *tx)
            .await
            .map_err(failed)?;
        tx.commit().await.map_err(failed)?;
        Ok(Project::restore(project, details, false))
    }
}
