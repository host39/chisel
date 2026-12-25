//! Changes to the sealed records of one account run under its vault row lock.
use crate::DbPool;
use chisel_core::{DomainError, DomainResult, Kind, RecordHead, SealedRecord};
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

fn failed(error: sqlx::Error) -> DomainError {
    DomainError::internal("database.encrypted.query.failed", error)
}

pub struct SqlxEncrypted {
    pool: DbPool,
    owner: Uuid,
}

#[derive(sqlx::FromRow)]
struct Head {
    id: Uuid,
    home_id: Uuid,
    kind: String,
    version: i32,
    kid: String,
}

/// A sealed value as it is stored.
#[derive(sqlx::FromRow)]
pub struct Sealed {
    pub id: Uuid,
    pub version: i32,
    pub kid: String,
    pub sealed: String,
}

impl SqlxEncrypted {
    pub fn new(pool: DbPool, owner: Uuid) -> Self {
        Self { pool, owner }
    }

    /// Match the client-facing timestamp used for a server job's proposal.
    pub async fn job_timestamp(&self) -> DomainResult<String> {
        sqlx::query_scalar(
            r#"SELECT to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')"#,
        )
        .fetch_one(&self.pool)
        .await
        .map_err(failed)
    }

    pub async fn heads(&self) -> DomainResult<Vec<RecordHead>> {
        self.job_heads(None, false, i64::MAX).await
    }

    /// Limit a server job to the requested home or to the caller's home index.
    pub async fn job_heads(
        &self,
        home: Option<Uuid>,
        homes_only: bool,
        max: i64,
    ) -> DomainResult<Vec<RecordHead>> {
        sqlx::query_as::<_, Head>(
            "SELECT id,home_id,kind,version,kid FROM encrypted_records
             WHERE owner_id=$1 AND ($2::uuid IS NULL OR home_id=$2)
             AND (NOT $3 OR kind='home') ORDER BY id LIMIT $4",
        )
        .bind(self.owner)
        .bind(home)
        .bind(homes_only)
        .bind(max.max(0))
        .fetch_all(&self.pool)
        .await
        .map_err(failed)?
        .into_iter()
        .map(|row| {
            Ok(RecordHead {
                id: row.id,
                home: row.home_id,
                kind: Kind::parse(&row.kind)?,
                version: row.version,
                kid: row.kid,
            })
        })
        .collect()
    }

    pub async fn read(&self, ids: &[Uuid]) -> DomainResult<Vec<Sealed>> {
        sqlx::query_as(
            "SELECT id,version,kid,sealed FROM encrypted_records WHERE owner_id=$1 AND id=ANY($2)",
        )
        .bind(self.owner)
        .bind(ids)
        .fetch_all(&self.pool)
        .await
        .map_err(failed)
    }

    /// Compute the aggregate in the same snapshot as the read. PostgreSQL sends no sealed
    /// content to the job if the total would exceed its budget.
    pub async fn job_read(&self, ids: &[Uuid], max_bytes: i64) -> DomainResult<Vec<Sealed>> {
        #[derive(sqlx::FromRow)]
        struct Limited {
            id: Uuid,
            version: i32,
            kid: String,
            sealed: Option<String>,
        }
        sqlx::query_as::<_, Limited>(
            "SELECT id,version,kid,
             CASE WHEN sum(octet_length(sealed)) OVER () <= $3 THEN sealed END AS sealed
             FROM encrypted_records WHERE owner_id=$1 AND id=ANY($2)",
        )
        .bind(self.owner)
        .bind(ids)
        .bind(max_bytes)
        .fetch_all(&self.pool)
        .await
        .map_err(failed)?
        .into_iter()
        .map(|row| {
            Ok(Sealed {
                id: row.id,
                version: row.version,
                kid: row.kid,
                sealed: row
                    .sealed
                    .ok_or_else(|| DomainError::validation("Choose a smaller set of records."))?,
            })
        })
        .collect()
    }

    pub async fn file(&self, id: Uuid) -> DomainResult<Option<Vec<u8>>> {
        sqlx::query_scalar(
            "SELECT file FROM encrypted_records WHERE owner_id=$1 AND id=$2 AND file IS NOT NULL",
        )
        .bind(self.owner)
        .bind(id)
        .fetch_optional(&self.pool)
        .await
        .map_err(failed)
    }

    /// Serialize edits with key changes and vault resets. No second pool connection is needed.
    pub async fn lock(&self) -> DomainResult<Account> {
        let mut tx = self.pool.begin().await.map_err(failed)?;
        let kid = sqlx::query_scalar("SELECT kid FROM auth.vaults WHERE user_id=$1 FOR UPDATE")
            .bind(self.owner)
            .fetch_optional(&mut *tx)
            .await
            .map_err(failed)?
            .ok_or_else(|| {
                DomainError::business_rule("Reload the account first.", "ENCRYPTION_NOT_SET_UP")
            })?;
        Ok(Account {
            tx,
            owner: self.owner,
            kid,
        })
    }
}

/// Dropping this transaction before commit discards its changes.
pub struct Account {
    tx: Transaction<'static, Postgres>,
    owner: Uuid,
    kid: String,
}

impl Account {
    pub async fn commit(self) -> DomainResult<()> {
        self.tx.commit().await.map_err(failed)
    }

    /// Stores a record in place of `version`, or a new one for 0. `false` when another device
    /// changed it first or its home is gone.
    pub async fn put(&mut self, record: &SealedRecord, version: i32) -> DomainResult<bool> {
        // Recheck the admitted key after acquiring the lock. A rotation may have won the race.
        if self.kid != record.kid() {
            return Ok(false);
        }
        let query = if version == 0 {
            sqlx::query(
                "INSERT INTO encrypted_records(owner_id,id,home_id,kind,kid,sealed,file)
                 SELECT $1,$2,$3,$4,$5,$6,$7 WHERE $2=$3 OR EXISTS (
                     SELECT FROM encrypted_records WHERE owner_id=$1 AND id=$3 AND kind='home')
                 ON CONFLICT DO NOTHING",
            )
        } else {
            sqlx::query(
                "UPDATE encrypted_records SET kid=$5,sealed=$6,file=$7,version=version+1,updated_at=now()
                 WHERE owner_id=$1 AND id=$2 AND home_id=$3 AND kind=$4 AND version=$8",
            )
        };
        let mut query = query
            .bind(self.owner)
            .bind(record.id())
            .bind(record.home())
            .bind(record.kind().label())
            .bind(record.kid())
            .bind(record.sealed())
            .bind(record.file());
        if version != 0 {
            query = query.bind(version);
        }
        let result = query.execute(&mut *self.tx).await.map_err(failed)?;
        Ok(result.rows_affected() == 1)
    }

    /// Replaces a photo while preserving the previous one if any part of the write fails.
    pub async fn replace_photo(
        &mut self,
        record: &SealedRecord,
        previous: Uuid,
        version: i32,
    ) -> DomainResult<bool> {
        let removed = sqlx::query(
            "DELETE FROM encrypted_records WHERE owner_id=$1 AND id=$2 AND home_id=$3
             AND kind='photo' AND version=$4 AND kid=$5",
        )
        .bind(self.owner)
        .bind(previous)
        .bind(record.home())
        .bind(version)
        .bind(record.kid())
        .execute(&mut *self.tx)
        .await
        .map_err(failed)?;
        if removed.rows_affected() != 1 {
            return Ok(false);
        }
        self.put(record, 0).await
    }

    /// Damaged record cleanup supplies its version and key. A home must be removed explicitly.
    pub async fn delete(&mut self, id: Uuid, only: Option<(i32, &str)>) -> DomainResult<bool> {
        let (version, kid) = only.unzip();
        let removed = sqlx::query(
            "DELETE FROM encrypted_records WHERE owner_id=$1 AND id=$2
             AND ($3::integer IS NULL OR (version=$3 AND kid=$4 AND kind <> 'home'))",
        )
        .bind(self.owner)
        .bind(id)
        .bind(version)
        .bind(kid)
        .execute(&mut *self.tx)
        .await
        .map_err(failed)?;
        Ok(only.is_none() || removed.rows_affected() == 1)
    }
}
