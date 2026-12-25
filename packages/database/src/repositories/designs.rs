use crate::repositories::SqlxProjects;
use chisel_core::{Camera, Design, DesignRepository, DomainError, DomainResult, Snapshot};
use sqlx::types::Json;
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct Stored {
    id: Uuid,
    parent_id: Option<Uuid>,
    summary: String,
    model: Json<Design>,
    author: String,
    request: Option<String>,
    created: String,
    kept: bool,
    views: Json<Vec<Camera>>,
}
impl From<Stored> for Snapshot {
    fn from(row: Stored) -> Self {
        Self {
            id: row.id,
            parent: row.parent_id,
            summary: row.summary,
            design: row.model.0,
            author: row.author,
            request: row.request,
            created: row.created,
            kept: row.kept,
            views: row.views.0,
        }
    }
}

/// Columns of [`Stored`] for rows named `d` in a project named `p`.
macro_rules! stored {
    ($head:literal, $tail:literal) => {
        concat!(
            $head,
            " SELECT d.id,d.parent_id,d.summary,d.model,d.author,d.request,
             to_char(d.created_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created,
             p.kept_option IS NOT DISTINCT FROM d.id AS kept,
             COALESCE((SELECT jsonb_agg(jsonb_build_object('room',v.room,'side',v.side)
                 ORDER BY v.created_at DESC,v.room,v.side)
                 FROM room_views v WHERE v.option_id=d.id),'[]') AS views ",
            $tail
        )
    };
}

#[async_trait::async_trait]
impl DesignRepository for SqlxProjects {
    async fn designs(&self, project: Uuid) -> DomainResult<Vec<Snapshot>> {
        let rows = sqlx::query_as::<_, Stored>(stored!(
            "",
            "FROM design_options d JOIN projects p ON d.project_id=p.id
             WHERE p.id=$1 AND p.owner_id IS NOT DISTINCT FROM $2 AND NOT d.pending
             ORDER BY d.created_at DESC,d.id"
        ))
        .bind(project)
        .bind(self.owner)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::internal("database.design.list.failed", e))?;
        Ok(rows.into_iter().map(Snapshot::from).collect())
    }
    async fn proposals(&self, project: Uuid) -> DomainResult<Vec<Snapshot>> {
        let rows = sqlx::query_as::<_, Stored>(stored!(
            "",
            "FROM design_options d JOIN projects p ON d.project_id=p.id
             WHERE p.id=$1 AND p.owner_id IS NOT DISTINCT FROM $2 AND d.pending
             ORDER BY d.created_at DESC,d.id"
        ))
        .bind(project)
        .bind(self.owner)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::internal("database.design.pending.failed", e))?;
        Ok(rows.into_iter().map(Snapshot::from).collect())
    }
    async fn propose(
        &self,
        project: Uuid,
        parent: Uuid,
        summary: &str,
        design: &Design,
        request: Option<&str>,
    ) -> DomainResult<Snapshot> {
        design.layout.validate()?;
        let row = sqlx::query_as::<_, Stored>(stored!(
            "WITH d AS (
             INSERT INTO design_options(project_id,parent_id,summary,model,pending,request,author)
             SELECT p.id,d.id,$4,$5,true,$6,
                 CASE WHEN $6::text IS NULL THEN 'assistant' ELSE 'conversation' END
             FROM projects p JOIN design_options d ON d.project_id=p.id
             WHERE p.id=$1 AND p.owner_id IS NOT DISTINCT FROM $2 AND d.id=$3 AND NOT d.pending
             AND (SELECT count(*) FROM design_options WHERE project_id=p.id AND pending)<20
             RETURNING *)",
            "FROM d JOIN projects p ON d.project_id=p.id"
        ))
        .bind(project)
        .bind(self.owner)
        .bind(parent)
        .bind(summary)
        .bind(Json(design))
        .bind(request)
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
        // A new option becomes the current one, so an earlier choice to keep another ends.
        let statement = if accept {
            stored!(
                "WITH d AS (
                 UPDATE design_options d SET pending=false,created_at=now() FROM projects p
                 WHERE p.id=$1 AND p.owner_id IS NOT DISTINCT FROM $2 AND d.project_id=p.id
                 AND d.id=$3 AND d.pending RETURNING d.*),
                 p AS (UPDATE projects SET kept_option=NULL,updated_at=now() FROM d
                 WHERE projects.id=d.project_id RETURNING projects.id,projects.kept_option)",
                "FROM d JOIN p ON d.project_id=p.id"
            )
        } else {
            stored!(
                "WITH d AS (
                 DELETE FROM design_options d USING projects p
                 WHERE p.id=$1 AND p.owner_id IS NOT DISTINCT FROM $2 AND d.project_id=p.id
                 AND d.id=$3 AND d.pending RETURNING d.*)",
                "FROM d JOIN projects p ON d.project_id=p.id"
            )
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
        let saved = sqlx::query_as::<_, Stored>(stored!(
            "WITH d AS (
             INSERT INTO design_options(project_id,parent_id,summary,model)
             SELECT p.id,$3,$4,$5 FROM projects p
             WHERE p.id=$1 AND p.owner_id IS NOT DISTINCT FROM $2
             AND ($3::uuid IS NULL OR EXISTS (
                 SELECT FROM design_options WHERE project_id=p.id AND id=$3 AND NOT pending))
             RETURNING *),
             p AS (UPDATE projects SET kept_option=NULL,updated_at=now() FROM d
             WHERE projects.id=d.project_id RETURNING projects.id,projects.kept_option)",
            "FROM d JOIN p ON d.project_id=p.id"
        ))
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
    async fn keep(&self, project: Uuid, option: &str) -> DomainResult<()> {
        let id = Uuid::parse_str(option).map_err(|_| DomainError::validation("Invalid option."))?;
        let kept = sqlx::query(
            "UPDATE projects p SET kept_option=d.id,updated_at=now() FROM design_options d
             WHERE p.id=$1 AND p.owner_id IS NOT DISTINCT FROM $2
             AND d.project_id=p.id AND d.id=$3 AND NOT d.pending",
        )
        .bind(project)
        .bind(self.owner)
        .bind(id)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::internal("database.design.keep.failed", e))?;
        if kept.rows_affected() == 0 {
            return Err(DomainError::not_found("Option", option));
        }
        Ok(())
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
        let home = local.create(None, "Design tests", "").await?;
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
            .propose(
                home.id(),
                first.id,
                "Pending",
                &design,
                Some("Make it a study"),
            )
            .await?;
        let draft_id = draft.id.to_string();
        assert_eq!(draft.author, "conversation");
        assert_eq!(draft.request.as_deref(), Some("Make it a study"));
        assert!(local.0.keep(home.id(), &draft_id).await.is_err());
        let first_id = first.id.to_string();
        assert!(other.keep(home.id(), &first_id).await.is_err());
        local.0.keep(home.id(), &first_id).await?;
        let kept = local.0.designs(home.id()).await?;
        assert_eq!(kept.iter().filter(|o| o.kept).count(), 1);
        assert!(kept.iter().any(|o| o.kept && o.id == first.id));
        assert_eq!(local.0.proposals(home.id()).await?.len(), 1);
        assert!(other.proposals(home.id()).await?.is_empty());
        assert!(other.decide(home.id(), &draft_id, true).await.is_err());
        assert_eq!(local.0.designs(home.id()).await?.len(), 2);
        local.0.decide(home.id(), &draft_id, false).await?;
        assert!(local.0.designs(home.id()).await?.iter().any(|o| o.kept));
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
        let next = local
            .0
            .propose(home.id(), first.id, "Assistant", &design, None)
            .await?;
        assert_eq!(next.author, "assistant");
        let accepted = local
            .0
            .decide(home.id(), &next.id.to_string(), true)
            .await?;
        assert!(!accepted.kept);
        assert!(!local.0.designs(home.id()).await?.iter().any(|o| o.kept));
        local.delete(&home.id().to_string()).await?;
        assert!(local.0.designs(home.id()).await?.is_empty());
        Ok(())
    }
}
