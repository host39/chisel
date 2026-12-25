use crate::DbPool;
use chisel_core::{DomainError, DomainResult, Project, ProjectDetails, ProjectRepository};
use uuid::Uuid;

pub struct SqlxProjects {
    pub(super) pool: DbPool,
    pub(super) owner: Option<Uuid>,
}
impl SqlxProjects {
    pub fn for_caller(pool: DbPool, caller: &str) -> DomainResult<Self> {
        let owner = match caller {
            "dev-user" => None,
            _ => Some(
                Uuid::parse_str(caller).map_err(|_| DomainError::forbidden("Invalid account."))?,
            ),
        };
        Ok(Self { pool, owner })
    }
}

#[derive(sqlx::FromRow)]
struct Row {
    id: Uuid,
    name: String,
    context: String,
    archived: bool,
}
impl Row {
    fn project(self) -> DomainResult<Project> {
        Ok(Project::restore(
            self.id,
            ProjectDetails::new(&self.name, &self.context)?,
            self.archived,
        ))
    }
}

#[async_trait::async_trait]
impl ProjectRepository for SqlxProjects {
    async fn covers(&self) -> DomainResult<Vec<chisel_core::ProjectCover>> {
        #[derive(sqlx::FromRow)]
        struct Cover {
            id: Uuid,
            cover_photo: Option<Uuid>,
            saved_view: Option<sqlx::types::Json<chisel_core::SavedCamera>>,
            has_plan: bool,
            option_count: i32,
            updated: String,
            model: Option<sqlx::types::Json<chisel_core::Design>>,
        }
        let rows = sqlx::query_as::<_, Cover>(
            "SELECT p.id,
                (SELECT id FROM photos WHERE project_id=p.id AND purpose='reference'
                 ORDER BY created_at DESC,id LIMIT 1) AS cover_photo,
                (SELECT jsonb_build_object('option',v.option_id,'room',v.room,'side',v.side)
                 FROM room_views v WHERE v.option_id=latest.id
                 ORDER BY v.created_at DESC,v.room,v.side LIMIT 1) AS saved_view,
                EXISTS (SELECT 1 FROM photos WHERE project_id=p.id AND purpose='plan') AS has_plan,
                (SELECT count(*)::int FROM design_options
                 WHERE project_id=p.id AND NOT pending) AS option_count,
                to_char(p.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS updated,
                latest.model
             FROM projects p
             LEFT JOIN LATERAL (
                 SELECT id,model FROM design_options
                 WHERE project_id=p.id AND NOT pending
                 ORDER BY id IS NOT DISTINCT FROM p.kept_option DESC,created_at DESC,id LIMIT 1
             ) latest ON TRUE
             WHERE p.owner_id IS NOT DISTINCT FROM $1
             ORDER BY p.updated_at DESC,p.id",
        )
        .bind(self.owner)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::internal("database.projects.covers.failed", e))?;
        Ok(rows
            .into_iter()
            .map(|row| {
                let design = row.model.map(|model| model.0);
                chisel_core::ProjectCover {
                    id: row.id,
                    open_notes: design.as_ref().map_or(0, chisel_core::Design::open_notes),
                    updated: row.updated,
                    cover_photo: row.cover_photo,
                    saved_view: row.saved_view.map(|view| view.0),
                    has_plan: row.has_plan || row.option_count > 0,
                    option_count: row.option_count,
                    rooms: design.map(|d| d.layout.rooms).unwrap_or_default(),
                }
            })
            .collect())
    }

    async fn list(&self) -> DomainResult<Vec<Project>> {
        sqlx::query_as::<_,Row>("SELECT id,name,context,archived FROM projects WHERE owner_id IS NOT DISTINCT FROM $1 ORDER BY updated_at DESC,id")
.bind(self.owner).fetch_all(&self.pool).await.map_err(|e|DomainError::internal("database.projects.list.failed",e))?.into_iter().map(Row::project).collect()
    }
    async fn get(&self, id: Uuid) -> DomainResult<Option<Project>> {
        sqlx::query_as::<_, Row>(
            "SELECT id,name,context,archived FROM projects WHERE owner_id IS NOT DISTINCT FROM $1 AND id=$2",
        )
        .bind(self.owner)
        .bind(id)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| DomainError::internal("database.projects.get.failed", e))?
        .map(Row::project)
        .transpose()
    }
    async fn create(&self, id: Option<Uuid>, details: ProjectDetails) -> DomainResult<Project> {
        let inserted = sqlx::query_as::<_, Row>(
            "INSERT INTO projects(id,owner_id,name,context)
             VALUES (COALESCE($1,gen_random_uuid()),$2,$3,$4)
             ON CONFLICT (id) DO NOTHING RETURNING id,name,context,archived",
        )
        .bind(id)
        .bind(self.owner)
        .bind(details.name())
        .bind(details.context())
        .fetch_optional(&self.pool)
        .await
        .map_err(|error| DomainError::internal("database.projects.create.failed", error))?;
        if let Some(row) = inserted {
            return row.project();
        }
        if let Some(id) = id
            && let Some(project) = self.get(id).await?
        {
            return Ok(project);
        }
        Err(DomainError::business_rule(
            "Couldn’t assign this home ID.",
            "PROJECT_ID_UNAVAILABLE",
        ))
    }

    async fn update(
        &self,
        id: Uuid,
        submitted: ProjectDetails,
        original: Option<ProjectDetails>,
    ) -> DomainResult<Option<Project>> {
        let mut transaction = self.pool.begin().await.map_err(|error| {
            DomainError::internal("database.projects.update.begin.failed", error)
        })?;
        let details = if let Some(original) = original {
            let row = sqlx::query_as::<_, Row>(
                "SELECT id,name,context,archived FROM projects
                 WHERE owner_id IS NOT DISTINCT FROM $1 AND id=$2 FOR UPDATE",
            )
            .bind(self.owner)
            .bind(id)
            .fetch_optional(&mut *transaction)
            .await
            .map_err(|error| {
                DomainError::internal("database.projects.update.read.failed", error)
            })?;
            let Some(row) = row else {
                return Ok(None);
            };
            ProjectDetails::new(&row.name, &row.context)?.reconcile(submitted, &original)?
        } else {
            submitted
        };
        let row = sqlx::query_as::<_, Row>(
            "UPDATE projects SET name=$3,context=$4,updated_at=now()
             WHERE owner_id IS NOT DISTINCT FROM $1 AND id=$2 RETURNING id,name,context,archived",
        )
        .bind(self.owner)
        .bind(id)
        .bind(details.name())
        .bind(details.context())
        .fetch_optional(&mut *transaction)
        .await
        .map_err(|error| DomainError::internal("database.projects.update.failed", error))?
        .map(Row::project)
        .transpose()?;
        transaction.commit().await.map_err(|error| {
            DomainError::internal("database.projects.update.commit.failed", error)
        })?;
        Ok(row)
    }
    async fn set_archived(&self, id: Uuid, archived: bool) -> DomainResult<Option<Project>> {
        sqlx::query_as::<_, Row>(
            "UPDATE projects SET archived=$3, updated_at=CASE WHEN archived=$3 THEN updated_at ELSE now() END
             WHERE owner_id IS NOT DISTINCT FROM $1 AND id=$2 RETURNING id,name,context,archived"
        ).bind(self.owner).bind(id).bind(archived)
        .fetch_optional(&self.pool).await
        .map_err(|e|DomainError::internal("database.projects.archive.failed",e))?
        .map(Row::project).transpose()
    }
    async fn delete(&self, id: Uuid) -> DomainResult<bool> {
        Ok(
            sqlx::query("DELETE FROM projects WHERE owner_id IS NOT DISTINCT FROM $1 AND id=$2")
                .bind(self.owner)
                .bind(id)
                .execute(&self.pool)
                .await
                .map_err(|e| DomainError::internal("database.projects.delete.failed", e))?
                .rows_affected()
                == 1,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{DbConfig, Env, create_pool};
    use chisel_core::{BoxError, ProjectService};

    #[tokio::test]
    #[ignore = "requires isolated migrated Postgres"]
    async fn retry_and_concurrent_home_edits_preserve_data() -> Result<(), BoxError> {
        let pool = create_pool(&DbConfig::parse(&Env::load())?);
        let local = ProjectService(SqlxProjects::for_caller(pool.clone(), "dev-user")?);
        let id: String = sqlx::query_scalar("SELECT gen_random_uuid()::text")
            .fetch_one(&pool)
            .await?;
        let (first, retry) = tokio::join!(
            local.create(Some(&id), "Original", "Original notes"),
            local.create(Some(&id), "Original", "Original notes")
        );
        assert_eq!(first?.id(), retry?.id());
        let original = Some(("Original", "Original notes"));
        let (name, notes) = tokio::join!(
            local.update(&id, "Renamed", "Original notes", original),
            local.update(&id, "Original", "Updated notes", original)
        );
        name?;
        notes?;
        let merged = local.get(&id).await?;
        assert_eq!(merged.details().name(), "Renamed");
        assert_eq!(merged.details().context(), "Updated notes");
        let stale = local
            .update(&id, "Another name", "Original notes", original)
            .await;
        assert!(matches!(stale, Err(error) if error.code() == "PROJECT_CHANGED"));
        let repeat = local
            .create(Some(&id), "Original", "Original notes")
            .await?;
        assert_eq!(repeat.details().name(), "Renamed");
        let outsider = ProjectService(SqlxProjects::for_caller(
            pool,
            "00000000-0000-4000-8000-000000000001",
        )?);
        assert!(outsider.create(Some(&id), "Other", "").await.is_err());
        local.delete(&id).await?;
        Ok(())
    }

    #[tokio::test]
    #[ignore = "requires isolated migrated Postgres"]
    async fn project_lifecycle_is_scoped_to_the_owner() -> Result<(), BoxError> {
        let pool = create_pool(&DbConfig::parse(&Env::load())?);
        assert!(SqlxProjects::for_caller(pool.clone(), "").is_err());
        let local = ProjectService(SqlxProjects::for_caller(pool.clone(), "dev-user")?);
        let other = ProjectService(SqlxProjects::for_caller(
            pool,
            "00000000-0000-4000-8000-000000000001",
        )?);
        let project = local.create(None, "Flat", "East facing").await?;
        let id = project.id().to_string();
        assert!(!other.list().await?.iter().any(|p| p.id() == project.id()));
        assert!(!other.0.covers().await?.iter().any(|c| c.id == project.id()));
        let covers = local.0.covers().await?;
        let cover = covers
            .iter()
            .find(|c| c.id == project.id())
            .ok_or("missing cover")?;
        assert!(!cover.has_plan && cover.cover_photo.is_none() && cover.rooms.is_empty());
        assert_eq!(cover.option_count, 0);
        assert!(cover.saved_view.is_none());
        for result in [
            other.get(&id).await,
            other.update(&id, "Changed", "", None).await,
        ] {
            assert!(matches!(result, Err(DomainError::EntityNotFound { .. })));
        }
        assert!(matches!(
            other.delete(&id).await,
            Err(DomainError::EntityNotFound { .. })
        ));
        assert_eq!(local.get(&id).await?.details().context(), "East facing");
        assert!(!project.archived());
        for flag in [true, false] {
            assert!(matches!(
                other.set_archived(&id, flag).await,
                Err(DomainError::EntityNotFound { .. })
            ));
        }
        let photo = local
            .attach(&id, chisel_core::Purpose::Reference, vec![1, 2, 3])
            .await?;
        for _ in 0..2 {
            let archived = local.set_archived(&id, true).await?;
            assert!(archived.archived());
            assert_eq!(archived.details().name(), "Flat");
            assert_eq!(archived.details().context(), "East facing");
        }
        assert!(
            local
                .list()
                .await?
                .iter()
                .any(|home| home.id() == project.id() && home.archived())
        );
        assert!(
            local
                .update(&id, "Home", "West facing", None)
                .await?
                .archived()
        );
        assert!(local.get(&id).await?.archived());
        assert!(!local.set_archived(&id, false).await?.archived());
        assert_eq!(
            local.content(&id, &photo.id.to_string()).await?,
            vec![1, 2, 3]
        );
        assert_eq!(local.get(&id).await?.details().name(), "Home");
        local.delete(&id).await?;
        assert!(matches!(
            local.get(&id).await,
            Err(DomainError::EntityNotFound { .. })
        ));
        Ok(())
    }
}
