use crate::repositories::SqlxProjects;
use chisel_core::{Design, DesignRepository, DomainError, DomainResult, Snapshot};
use sqlx::types::Json;
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct Stored {
    id: Uuid,
    parent_id: Option<Uuid>,
    summary: String,
    model: Json<Design>,
}
impl From<Stored> for Snapshot {
    fn from(row: Stored) -> Self {
        Self {
            id: row.id,
            parent: row.parent_id,
            summary: row.summary,
            design: row.model.0,
        }
    }
}

#[async_trait::async_trait]
impl DesignRepository for SqlxProjects {
    async fn designs(&self, project: Uuid) -> DomainResult<Vec<Snapshot>> {
        let rows = sqlx::query_as::<_, Stored>(
            "SELECT d.id,d.parent_id,d.summary,d.model FROM design_options d
JOIN projects p ON d.project_id=p.id
WHERE p.id=$1 AND p.owner_id IS NOT DISTINCT FROM $2 AND NOT d.pending
ORDER BY d.created_at DESC,d.id",
        )
        .bind(project)
        .bind(self.owner)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::internal("database.design.list.failed", e))?;
        Ok(rows.into_iter().map(Snapshot::from).collect())
    }
    async fn proposals(&self, project: Uuid) -> DomainResult<Vec<Snapshot>> {
        let rows=sqlx::query_as::<_,Stored>(
        "SELECT d.id,d.parent_id,d.summary,d.model FROM design_options d JOIN projects p ON d.project_id=p.id
        WHERE p.id=$1 AND p.owner_id IS NOT DISTINCT FROM $2 AND d.pending ORDER BY d.created_at DESC,d.id")
        .bind(project).bind(self.owner).fetch_all(&self.pool).await.map_err(|e|DomainError::internal("database.design.pending.failed",e))?;
        Ok(rows.into_iter().map(Snapshot::from).collect())
    }
    async fn propose(
        &self,
        project: Uuid,
        parent: Uuid,
        summary: &str,
        design: &Design,
    ) -> DomainResult<Snapshot> {
        design.layout.validate()?;
        let row = sqlx::query_as::<_, Stored>(
            "INSERT INTO design_options(project_id,parent_id,summary,model,pending)
        SELECT p.id,d.id,$4,$5,true FROM projects p JOIN design_options d ON d.project_id=p.id
        WHERE p.id=$1 AND p.owner_id IS NOT DISTINCT FROM $2 AND d.id=$3 AND NOT d.pending
        AND (SELECT count(*) FROM design_options WHERE project_id=p.id AND pending)<20
        RETURNING id,parent_id,summary,model",
        )
        .bind(project)
        .bind(self.owner)
        .bind(parent)
        .bind(summary)
        .bind(Json(design))
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| DomainError::internal("database.design.propose.failed", e))?
        .ok_or_else(|| {
            DomainError::business_rule(
                "Check the parent option and review pending edits.",
                "PROPOSAL_UNAVAILABLE",
            )
        })?;
        Ok(row.into())
    }
    async fn decide(&self, project: Uuid, proposal: &str, accept: bool) -> DomainResult<Snapshot> {
        let id =
            Uuid::parse_str(proposal).map_err(|_| DomainError::validation("Invalid proposal."))?;
        let statement = if accept {
            "UPDATE design_options d SET pending=false, created_at=now() FROM projects p
        WHERE p.id=$1 AND p.owner_id IS NOT DISTINCT FROM $2 AND d.project_id=p.id AND d.id=$3 AND d.pending
        RETURNING d.id,d.parent_id,d.summary,d.model"
        } else {
            "DELETE FROM design_options d USING projects p
        WHERE p.id=$1 AND p.owner_id IS NOT DISTINCT FROM $2 AND d.project_id=p.id AND d.id=$3 AND d.pending
        RETURNING d.id,d.parent_id,d.summary,d.model"
        };
        let row = sqlx::query_as::<_, Stored>(statement)
            .bind(project)
            .bind(self.owner)
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(|e| DomainError::internal("database.design.decide.failed", e))?
            .ok_or_else(|| DomainError::not_found("Pending change", proposal))?;
        Ok(row.into())
    }
    async fn save_design(
        &self,
        project: Uuid,
        parent: Option<Uuid>,
        summary: &str,
        design: &Design,
    ) -> DomainResult<Snapshot> {
        design.layout.validate()?;
        let saved = sqlx::query_as::<_, Stored>(
            "INSERT INTO design_options(project_id,parent_id,summary,model)
 SELECT p.id,$3,$4,$5 FROM projects p
 WHERE p.id=$1 AND p.owner_id IS NOT DISTINCT FROM $2
 AND ($3::uuid IS NULL OR EXISTS (SELECT FROM design_options WHERE project_id=p.id AND id=$3 AND NOT pending))
 RETURNING id,parent_id,summary,model",
        )
        .bind(project)
        .bind(self.owner)
        .bind(parent)
        .bind(summary)
        .bind(Json(design))
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| DomainError::internal("database.design.save.failed", e))?
        .ok_or_else(|| DomainError::not_found("Project or parent design", project.to_string()))?;
        Ok(saved.into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{DbConfig, Env, create_pool};
    use chisel_core::{BoxError, Layout, ProjectService, Room};

    #[tokio::test]
    #[ignore = "requires isolated migrated Postgres"]
    async fn keeps_options_immutable_and_private() -> Result<(), BoxError> {
        let pool = create_pool(&DbConfig::parse(&Env::load())?);
        let local = ProjectService(SqlxProjects::for_caller(pool.clone(), "dev-user")?);
        let other = SqlxProjects::for_caller(pool.clone(), "00000000-0000-4000-8000-000000000001")?;
        let home = local.create("Design tests", "").await?;
        let mut design = Design {
            review: None,
            changes: Vec::new(),
            source: "vector".into(),
            layout: Layout {
                questions: vec![],
                estimated: false,
                rooms: vec![Room {
                    name: "Bedroom".into(),
                    x: 0,
                    y: 0,
                    width: 4000,
                    depth: 3000,
                    confidence: 100,
                    openings: vec![],
                }],
            },
        };
        let first = local
            .0
            .save_design(home.id(), None, "Plan", &design)
            .await?;
        assert!(other.designs(home.id()).await?.is_empty());
        assert!(
            other
                .save_design(home.id(), None, "Copy", &design)
                .await
                .is_err()
        );
        design.layout.rooms[0].name = "Study".into();
        let second = local
            .0
            .save_design(home.id(), Some(first.id), "Renamed", &design)
            .await?;
        let draft = local
            .0
            .propose(home.id(), first.id, "Pending", &design)
            .await?;
        let draft_id = draft.id.to_string();
        assert_eq!(local.0.proposals(home.id()).await?.len(), 1);
        assert!(other.proposals(home.id()).await?.is_empty());
        assert!(other.decide(home.id(), &draft_id, true).await.is_err());
        assert_eq!(local.0.designs(home.id()).await?.len(), 2);
        local.0.decide(home.id(), &draft_id, false).await?;
        assert!(local.0.decide(home.id(), &draft_id, true).await.is_err());
        let saved = local.0.designs(home.id()).await?;
        assert_eq!(saved.len(), 2);
        assert_eq!(second.parent, Some(first.id));
        assert_eq!(saved[1].design.layout.rooms[0].name, "Bedroom");
        let id = home.id().to_string();
        assert!(local.set_archived(&id, true).await?.archived());
        let archived = local.0.designs(home.id()).await?;
        assert_eq!(archived.len(), saved.len());
        assert_eq!(archived[0].id, saved[0].id);
        assert!(!local.set_archived(&id, false).await?.archived());
        assert_eq!(local.0.designs(home.id()).await?[0].id, saved[0].id);
        local.delete(&home.id().to_string()).await?;
        assert!(local.0.designs(home.id()).await?.is_empty());
        Ok(())
    }
}
