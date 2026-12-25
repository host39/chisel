//! Encrypted accounts. Changes go through [`Account`], which holds the account's lock, so two
//! devices never turn encryption on and off at once.
use chisel_core::{
    Design, DomainError, DomainResult, Ending, HomePart, Kind, OptionPart, ProjectDetails, Purpose,
    RecordHead, SealedRecord, ViewPart,
};
use sqlx::{PgConnection, Postgres, Transaction, types::Json};
use tokio::sync::{Semaphore, SemaphorePermit};
use uuid::Uuid;

use crate::DbPool;

/// While one request holds a lock it reads the vault on a second connection. Waiting requests must
/// leave some in the pool.
static CHANGES: Semaphore = Semaphore::const_new(2);

fn failed(error: sqlx::Error) -> DomainError {
    DomainError::internal("database.encrypted.query.failed", error)
}

/// Bad values and broken references (classes 22 and 23) come from the device.
fn refused(error: sqlx::Error) -> DomainError {
    let device = error
        .as_database_error()
        .and_then(|e| e.code())
        .is_some_and(|code| code.starts_with("22") || code.starts_with("23"));
    if device {
        return DomainError::validation("Check the home that is written back.");
    }
    failed(error)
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

async fn ending(connection: &mut PgConnection, owner: Uuid) -> DomainResult<Option<Ending>> {
    let copied =
        sqlx::query_scalar::<_, bool>("SELECT copied FROM encryption_endings WHERE owner_id=$1")
            .bind(owner)
            .fetch_optional(connection)
            .await
            .map_err(failed)?;
    Ok(copied.map(|copied| {
        if copied {
            Ending::Copied
        } else {
            Ending::Copying
        }
    }))
}

impl SqlxEncrypted {
    pub fn new(pool: DbPool, owner: Uuid) -> Self {
        Self { pool, owner }
    }

    pub async fn heads(&self) -> DomainResult<Vec<RecordHead>> {
        sqlx::query_as::<_, Head>(
            "SELECT id,home_id,kind,version,kid FROM encrypted_records WHERE owner_id=$1 ORDER BY id",
        )
        .bind(self.owner)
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

    /// Homes stored in plaintext.
    pub async fn homes(&self) -> DomainResult<Vec<Uuid>> {
        sqlx::query_scalar("SELECT id FROM projects WHERE owner_id=$1 ORDER BY updated_at DESC,id")
            .bind(self.owner)
            .fetch_all(&self.pool)
            .await
            .map_err(failed)
    }

    pub async fn ending(&self) -> DomainResult<Option<Ending>> {
        ending(&mut *self.pool.acquire().await.map_err(failed)?, self.owner).await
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

    /// Everything a plaintext home holds except its pictures, options after the ones they follow.
    pub async fn export(&self, home: Uuid) -> DomainResult<Vec<(Uuid, HomePart)>> {
        let mut tx = self.pool.begin().await.map_err(failed)?;
        // One snapshot for the four reads.
        sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
            .execute(&mut *tx)
            .await
            .map_err(failed)?;
        let (name, context, archived, updated) =
            sqlx::query_as::<_, (String, String, bool, String)>(
                "SELECT name,context,archived,
             to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')
             FROM projects WHERE id=$1 AND owner_id=$2",
            )
            .bind(home)
            .bind(self.owner)
            .fetch_optional(&mut *tx)
            .await
            .map_err(failed)?
            .ok_or_else(|| DomainError::not_found("Home", home.to_string()))?;
        let details = ProjectDetails::new(&name, &context)?;
        let mut parts = vec![(
            home,
            HomePart::Home {
                details,
                archived,
                updated,
            },
        )];

        #[derive(sqlx::FromRow)]
        struct Stored {
            id: Uuid,
            parent_id: Option<Uuid>,
            author: String,
            summary: String,
            request: Option<String>,
            created: String,
            pending: bool,
            kept: bool,
            model: Json<Design>,
        }
        let options = sqlx::query_as::<_, Stored>(
            "SELECT d.id,d.parent_id,d.author,d.summary,d.request,d.pending,d.model,
             to_char(d.created_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS created,
             p.kept_option IS NOT DISTINCT FROM d.id AS kept
             FROM design_options d JOIN projects p ON p.id=d.project_id
             WHERE p.id=$1 ORDER BY d.created_at,d.id",
        )
        .bind(home)
        .fetch_all(&mut *tx)
        .await
        .map_err(failed)?;
        parts.extend(options.into_iter().map(|row| {
            let part = OptionPart {
                parent: row.parent_id,
                author: row.author,
                summary: row.summary,
                request: row.request,
                created: row.created,
                pending: row.pending,
                kept: row.kept,
                design: row.model.0,
            };
            (row.id, HomePart::Option(Box::new(part)))
        }));

        let photos = sqlx::query_as::<_, (Uuid, String, String)>(
            "SELECT id,purpose,
             to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')
             FROM photos WHERE project_id=$1 ORDER BY created_at,id",
        )
        .bind(home)
        .fetch_all(&mut *tx)
        .await
        .map_err(failed)?;
        for (id, purpose, created) in photos {
            let purpose = Purpose::parse(&purpose)?;
            parts.push((id, HomePart::Photo { purpose, created }));
        }

        #[derive(sqlx::FromRow)]
        struct View {
            id: Uuid,
            option_id: Uuid,
            room: i32,
            side: String,
            provider: String,
            requested_model: String,
            served_model: Option<String>,
            created: String,
        }
        let views = sqlx::query_as::<_, View>(
            "SELECT v.id,v.option_id,v.room,v.side,v.provider,v.requested_model,v.served_model,
             to_char(v.created_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS created
             FROM room_views v JOIN design_options d ON d.id=v.option_id
             WHERE d.project_id=$1 ORDER BY v.created_at,v.id",
        )
        .bind(home)
        .fetch_all(&mut *tx)
        .await
        .map_err(failed)?;
        parts.extend(views.into_iter().map(|row| {
            let part = ViewPart {
                option: row.option_id,
                room: row.room,
                side: row.side,
                provider: row.provider,
                requested_model: row.requested_model,
                served_model: row.served_model,
                created: row.created,
            };
            (row.id, HomePart::View(part))
        }));
        Ok(parts)
    }

    /// Takes the account's lock. Read the vault's state after this, so it still holds for what
    /// follows, and [`Account::commit`] at the end.
    pub async fn lock(&self) -> DomainResult<Account> {
        let permit = CHANGES
            .acquire()
            .await
            .map_err(|e| DomainError::internal("database.encrypted.lock.failed", e))?;
        let mut tx = self.pool.begin().await.map_err(failed)?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('encrypted:'||$1::text,0))")
            .bind(self.owner)
            .execute(&mut *tx)
            .await
            .map_err(failed)?;
        Ok(Account {
            tx,
            owner: self.owner,
            _permit: permit,
        })
    }
}

/// An account no other request changes until this one ends. Dropping it changes nothing.
pub struct Account {
    tx: Transaction<'static, Postgres>,
    owner: Uuid,
    _permit: SemaphorePermit<'static>,
}

impl Account {
    pub async fn commit(self) -> DomainResult<()> {
        self.tx.commit().await.map_err(failed)
    }

    pub async fn ending(&mut self) -> DomainResult<Option<Ending>> {
        ending(&mut self.tx, self.owner).await
    }

    /// Stores a record in place of `version`, or a new one for 0. `false` when another device
    /// changed it first or its home is gone.
    pub async fn put(&mut self, record: &SealedRecord, version: i32) -> DomainResult<bool> {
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

    /// Deletes a record, and with a home everything in it.
    pub async fn delete(&mut self, id: Uuid) -> DomainResult<()> {
        sqlx::query("DELETE FROM encrypted_records WHERE owner_id=$1 AND id=$2")
            .bind(self.owner)
            .bind(id)
            .execute(&mut *self.tx)
            .await
            .map_err(failed)?;
        Ok(())
    }

    /// Deletes a plaintext home once every part of it has its sealed record.
    pub async fn sealed(&mut self, home: Uuid) -> DomainResult<bool> {
        let project = sqlx::query("SELECT FROM projects WHERE id=$1 AND owner_id=$2 FOR UPDATE")
            .bind(home)
            .bind(self.owner)
            .fetch_optional(&mut *self.tx)
            .await
            .map_err(failed)?;
        // Another device was faster.
        if project.is_none() {
            return Ok(true);
        }
        let result = sqlx::query(
            "DELETE FROM projects p WHERE p.id=$1 AND p.owner_id=$2 AND NOT EXISTS (
                 SELECT part.id FROM (
                     SELECT p.id
                     UNION ALL SELECT id FROM design_options WHERE project_id=p.id
                     UNION ALL SELECT id FROM photos WHERE project_id=p.id
                     UNION ALL SELECT v.id FROM room_views v JOIN design_options d ON d.id=v.option_id
                         WHERE d.project_id=p.id
                 ) part
                 WHERE NOT EXISTS (SELECT FROM encrypted_records r
                     WHERE r.owner_id=$2 AND r.id=part.id AND r.home_id=p.id))",
        )
        .bind(home)
        .bind(self.owner)
        .execute(&mut *self.tx)
        .await
        .map_err(failed)?;
        Ok(result.rows_affected() == 1)
    }

    /// Starts turning encryption off. `false` while plaintext homes still wait to be sealed.
    pub async fn begin_ending(&mut self) -> DomainResult<bool> {
        if self.ending().await?.is_some() {
            return Ok(true);
        }
        let result = sqlx::query(
            "INSERT INTO encryption_endings(owner_id)
             SELECT $1 WHERE NOT EXISTS (SELECT FROM projects WHERE owner_id=$1)",
        )
        .bind(self.owner)
        .execute(&mut *self.tx)
        .await
        .map_err(failed)?;
        Ok(result.rows_affected() == 1)
    }

    /// Marks the copies complete. `false` while a sealed record has none.
    pub async fn finish_copies(&mut self) -> DomainResult<bool> {
        let result = sqlx::query(
            "UPDATE encryption_endings SET copied=true WHERE owner_id=$1 AND NOT EXISTS (
                 SELECT FROM encrypted_records r WHERE r.owner_id=$1 AND NOT CASE r.kind
                     WHEN 'home' THEN EXISTS (
                         SELECT FROM projects WHERE id=r.id AND owner_id=$1)
                     WHEN 'option' THEN EXISTS (
                         SELECT FROM design_options WHERE id=r.id AND project_id=r.home_id)
                     WHEN 'photo' THEN EXISTS (
                         SELECT FROM photos WHERE id=r.id AND project_id=r.home_id)
                     ELSE EXISTS (
                         SELECT FROM room_views v JOIN design_options d ON d.id=v.option_id
                         WHERE v.id=r.id AND d.project_id=r.home_id)
                 END)",
        )
        .bind(self.owner)
        .execute(&mut *self.tx)
        .await
        .map_err(failed)?;
        Ok(result.rows_affected() == 1)
    }

    /// Keeps encryption: deletes the plaintext copies and lets the sealed records change again.
    pub async fn cancel_ending(&mut self) -> DomainResult<()> {
        if self.ending().await?.is_none() {
            return Ok(());
        }
        for statement in [
            "DELETE FROM projects WHERE owner_id=$1",
            "DELETE FROM encryption_endings WHERE owner_id=$1",
        ] {
            sqlx::query(statement)
                .bind(self.owner)
                .execute(&mut *self.tx)
                .await
                .map_err(failed)?;
        }
        Ok(())
    }

    /// Deletes every sealed record, for an account without a vault.
    pub async fn clear(&mut self) -> DomainResult<()> {
        for statement in [
            "DELETE FROM encrypted_records WHERE owner_id=$1",
            "DELETE FROM encryption_endings WHERE owner_id=$1",
        ] {
            sqlx::query(statement)
                .bind(self.owner)
                .execute(&mut *self.tx)
                .await
                .map_err(failed)?;
        }
        Ok(())
    }

    /// Writes one part of a home back in plaintext. The home comes first and an option after the
    /// one it follows. Writing a part again replaces it, and pictures never change.
    pub async fn restore(
        &mut self,
        home: Uuid,
        id: Uuid,
        part: HomePart,
        file: Option<Vec<u8>>,
    ) -> DomainResult<bool> {
        let query = match part {
            HomePart::Home { details, archived, updated } => sqlx::query(
                "INSERT INTO projects(id,owner_id,name,context,archived,updated_at)
                 SELECT $1,$3,$4,$5,$6,$7::timestamptz WHERE $1=$2
                 ON CONFLICT (id) DO UPDATE SET name=excluded.name,context=excluded.context,
                     archived=excluded.archived,updated_at=excluded.updated_at
                 WHERE projects.owner_id=$3",
            )
            .bind(id)
            .bind(home)
            .bind(self.owner)
            .bind(details.name().to_owned())
            .bind(details.context().to_owned())
            .bind(archived)
            .bind(updated),
            HomePart::Option(option) => {
                let query = sqlx::query(
                    "WITH home AS (SELECT id FROM projects WHERE id=$2 AND owner_id=$3),
                     saved AS (INSERT INTO design_options(
                         id,project_id,parent_id,author,summary,request,created_at,pending,model)
                     SELECT $1,home.id,$4,$5,$6,$7,$8::timestamptz,$9,$11 FROM home
                     ON CONFLICT (id) DO UPDATE SET parent_id=excluded.parent_id,
                         author=excluded.author,summary=excluded.summary,request=excluded.request,
                         created_at=excluded.created_at,pending=excluded.pending,model=excluded.model
                     WHERE design_options.project_id=excluded.project_id RETURNING id)
                     UPDATE projects SET kept_option=CASE WHEN $10 THEN saved.id
                         WHEN kept_option=saved.id THEN NULL ELSE kept_option END
                     FROM saved WHERE projects.id=$2",
                );
                query
                    .bind(id)
                    .bind(home)
                    .bind(self.owner)
                    .bind(option.parent)
                    .bind(option.author)
                    .bind(option.summary)
                    .bind(option.request)
                    .bind(option.created)
                    .bind(option.pending)
                    .bind(option.kept)
                    .bind(Json(option.design))
            }
            HomePart::Photo { purpose, created } => sqlx::query(
                "INSERT INTO photos(id,project_id,purpose,created_at,content)
                 SELECT $1,id,$4,$5::timestamptz,$6 FROM projects WHERE id=$2 AND owner_id=$3
                 ON CONFLICT (id) DO UPDATE SET created_at=excluded.created_at
                 WHERE photos.project_id=excluded.project_id",
            )
            .bind(id)
            .bind(home)
            .bind(self.owner)
            .bind(purpose.label())
            .bind(created)
            .bind(file),
            HomePart::View(view) => sqlx::query(
                "INSERT INTO room_views(id,option_id,room,side,provider,requested_model,served_model,created_at,content)
                 SELECT $1,d.id,$5,$6,$7,$8,$9,$10::timestamptz,$11
                 FROM design_options d JOIN projects p ON p.id=d.project_id
                 WHERE p.id=$2 AND p.owner_id=$3 AND d.id=$4
                 ON CONFLICT (id) DO UPDATE SET created_at=excluded.created_at
                 WHERE room_views.option_id=excluded.option_id",
            )
            .bind(id)
            .bind(home)
            .bind(self.owner)
            .bind(view.option)
            .bind(view.room)
            .bind(view.side)
            .bind(view.provider)
            .bind(view.requested_model)
            .bind(view.served_model)
            .bind(view.created)
            .bind(file),
        };
        let result = query.execute(&mut *self.tx).await.map_err(refused)?;
        Ok(result.rows_affected() == 1)
    }
}
