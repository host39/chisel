use crate::repositories::SqlxProjects;
use chisel_core::{DomainError, DomainResult, Photo, PhotoRepository, Purpose};
use uuid::Uuid;

#[async_trait::async_trait]
impl PhotoRepository for SqlxProjects {
    async fn photos(&self, project: Uuid) -> DomainResult<Vec<Photo>> {
        sqlx::query_as::<_, (Uuid, String)>(
            "SELECT f.id,f.purpose FROM photos f JOIN projects p ON p.id=f.project_id
 WHERE p.owner_id IS NOT DISTINCT FROM $1 AND p.id=$2 ORDER BY f.created_at DESC,f.id",
        )
        .bind(self.owner)
        .bind(project)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::internal("database.photos.list.failed", e))?
        .into_iter()
        .map(|(id, purpose)| {
            Ok(Photo {
                id,
                purpose: Purpose::parse(&purpose)?,
            })
        })
        .collect()
    }
    async fn attach(
        &self,
        project: Uuid,
        purpose: Purpose,
        content: Vec<u8>,
    ) -> DomainResult<Option<Photo>> {
        let result = sqlx::query_scalar::<_, Uuid>(
            "INSERT INTO photos(project_id,purpose,content)
 SELECT id,$3,$4 FROM projects WHERE owner_id IS NOT DISTINCT FROM $1 AND id=$2
 RETURNING id",
        )
        .bind(self.owner)
        .bind(project)
        .bind(purpose.label())
        .bind(content)
        .fetch_optional(&self.pool)
        .await;
        match result {
            Ok(value) => Ok(value.map(|id| Photo { id, purpose })),
            Err(sqlx::Error::Database(error))
                if error.constraint() == Some("one_plan_per_project") =>
            {
                Err(DomainError::business_rule(
                    "Remove the current floor plan first.",
                    "PLAN_EXISTS",
                ))
            }
            Err(error) => Err(DomainError::internal(
                "database.photos.create.failed",
                error,
            )),
        }
    }
    async fn replace_plan(
        &self,
        project: Uuid,
        previous: Uuid,
        content: Vec<u8>,
    ) -> DomainResult<Option<Photo>> {
        // A new identity keeps old layouts from reading a different source image.
        let id = sqlx::query_scalar::<_, Uuid>(
            "UPDATE photos f SET id=gen_random_uuid(),created_at=now(),content=$4 FROM projects p
             WHERE p.id=f.project_id AND p.owner_id IS NOT DISTINCT FROM $1
             AND p.id=$2 AND f.id=$3 AND f.purpose='plan' RETURNING f.id",
        )
        .bind(self.owner)
        .bind(project)
        .bind(previous)
        .bind(content)
        .fetch_optional(&self.pool)
        .await
        .map_err(|error| DomainError::internal("database.photos.replace.failed", error))?;
        Ok(id.map(|id| Photo {
            id,
            purpose: Purpose::Plan,
        }))
    }

    async fn content(&self, project: Uuid, photo: Uuid) -> DomainResult<Option<Vec<u8>>> {
        sqlx::query_scalar(
            "SELECT f.content FROM photos f JOIN projects p ON p.id=f.project_id
 WHERE p.owner_id IS NOT DISTINCT FROM $1 AND p.id=$2 AND f.id=$3",
        )
        .bind(self.owner)
        .bind(project)
        .bind(photo)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| DomainError::internal("database.photos.read.failed", e))
    }
    async fn remove(&self, project: Uuid, photo: Uuid) -> DomainResult<bool> {
        Ok(sqlx::query(
            "DELETE FROM photos f USING projects p WHERE p.id=f.project_id
 AND p.owner_id IS NOT DISTINCT FROM $1 AND p.id=$2 AND f.id=$3",
        )
        .bind(self.owner)
        .bind(project)
        .bind(photo)
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::internal("database.photos.delete.failed", e))?
        .rows_affected()
            == 1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{DbConfig, Env, create_pool};
    use chisel_core::{BoxError, ProjectService};

    #[tokio::test]
    #[ignore = "requires isolated migrated Postgres"]
    async fn photos_share_project_permissions_and_lifetime() -> Result<(), BoxError> {
        let pool = create_pool(&DbConfig::parse(&Env::load())?);
        let local = ProjectService(SqlxProjects::for_caller(pool.clone(), "dev-user")?);
        let other = ProjectService(SqlxProjects::for_caller(
            pool.clone(),
            "00000000-0000-4000-8000-000000000001",
        )?);
        let project = local.create(None, "Flat", "").await?;
        let id = project.id().to_string();
        let plan = local.attach(&id, Purpose::Plan, vec![1]).await?;
        assert!(matches!(
            local.attach(&id, Purpose::Plan, vec![2]).await,
            Err(DomainError::BusinessRule { .. })
        ));
        let photo = local
            .attach(&id, Purpose::Reference, vec![3])
            .await?
            .id
            .to_string();
        assert_eq!(local.photos(&id).await?.len(), 2);
        assert!(other.photos(&id).await.is_err());
        assert!(
            other
                .attach(&id, Purpose::Reference, vec![4])
                .await
                .is_err()
        );
        assert!(other.remove(&id, &photo).await.is_err());
        assert!(other.content(&id, &photo).await.is_err());
        let previous = plan.id.to_string();
        assert!(other.replace_plan(&id, &previous, vec![4]).await.is_err());
        assert!(local.replace_plan(&id, &previous, vec![]).await.is_err());
        assert!(local.replace_plan(&id, &photo, vec![4]).await.is_err());
        assert_eq!(local.content(&id, &previous).await?, vec![1]);
        let (first, second) = tokio::join!(
            local.replace_plan(&id, &previous, vec![5]),
            local.replace_plan(&id, &previous, vec![6])
        );
        let (replacement, content) = match (first, second) {
            (Ok(replacement), Err(_)) => (replacement, vec![5]),
            (Err(_), Ok(replacement)) => (replacement, vec![6]),
            _ => return Err("only one replacement may use the same previous plan".into()),
        };
        assert!(local.content(&id, &previous).await.is_err());
        assert_eq!(
            local.content(&id, &replacement.id.to_string()).await?,
            content
        );
        assert_eq!(local.content(&id, &photo).await?, vec![3]);
        local.remove(&id, &photo).await?;
        assert!(local.content(&id, &photo).await.is_err());
        local.delete(&id).await?;
        assert!(
            !sqlx::query_scalar::<_, bool>("SELECT EXISTS(SELECT FROM photos WHERE id=$1)")
                .bind(replacement.id)
                .fetch_one(&pool)
                .await?
        );
        Ok(())
    }
}
