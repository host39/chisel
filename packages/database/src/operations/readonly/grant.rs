//! Provisions a database-specific reporting login and limits it to `SELECT` on registered tables.

use sqlx::AssertSqlSafe;

use crate::operations::describe::SCHEMA_TABLES;
use crate::operations::readonly::role;
use crate::types::{DbPool, ReadonlyConfig};

const STATEMENT_TIMEOUT: &str = "30s";

/// Hands the password to the server as a bound value, readable until the transaction ends. sqlx
/// logs the text of every statement at `debug`, and of slow ones at `warn`, but never the bound
/// values.
const SET_PASSWORD: &str = "SELECT set_config('migrate.readonly_password', $1, true)";

#[derive(Debug, thiserror::Error)]
pub enum GrantError {
    #[error("database.readonly.invalid-identifier")]
    InvalidIdentifier,
    #[error("database.readonly.database-mismatch")]
    WrongDatabase,
    #[error(
        "database.readonly.unsafe-role Choose an unused DB_READONLY_USER dedicated to this database"
    )]
    UnsafeRole,
    #[error("database.readonly.connect-failed Check CONNECT grants on the configured database")]
    ConnectFailed,
    #[error("database.readonly.password-update-failed")]
    PasswordUpdate,
    #[error("database.readonly.unknown-omitted-column")]
    UnknownOmittedColumn,
    #[error("database.readonly.no-selectable-columns")]
    NoSelectableColumns,
    #[error("database.readonly.query.failed")]
    Query(#[from] sqlx::Error),
}

/// `GRANT SELECT` for one table, limited to the columns that are not omitted.
fn select_grant(
    role: &str,
    table: &str,
    all_columns: &[String],
    omitted_columns: &[&str],
) -> Result<String, GrantError> {
    let quoted_table = quote(table)?;
    let role = quote(role)?;
    if omitted_columns.is_empty() {
        return Ok(format!(
            "GRANT SELECT ON TABLE public.{quoted_table} TO {role};"
        ));
    }

    if omitted_columns
        .iter()
        .any(|omitted| !all_columns.iter().any(|column| column == omitted))
    {
        return Err(GrantError::UnknownOmittedColumn);
    }

    let selectable = all_columns
        .iter()
        .filter(|column| !omitted_columns.contains(&column.as_str()))
        .map(|column| quote(column))
        .collect::<Result<Vec<_>, _>>()?;
    if selectable.is_empty() {
        return Err(GrantError::NoSelectableColumns);
    }

    Ok(format!(
        "GRANT SELECT ({}) ON public.{quoted_table} TO {role};",
        selectable.join(", ")
    ))
}

/// Preserve named grants and the deployment login before restricting CONNECT.
fn statements(
    database: &str,
    name: &str,
    table_grants: Vec<String>,
) -> Result<Vec<String>, GrantError> {
    let quoted_database = quote(database)?;
    let role = quote(name)?;
    let mut statements = vec![
        format!("GRANT CONNECT ON DATABASE {quoted_database} TO CURRENT_USER, {role};"),
        format!("REVOKE CONNECT ON DATABASE {quoted_database} FROM PUBLIC;"),
        format!("GRANT USAGE ON SCHEMA public TO {role};"),
        format!("REVOKE SELECT ON ALL TABLES IN SCHEMA public FROM {role};"),
    ];
    statements.extend(table_grants);
    statements.extend([
        format!("GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO {role};"),
        format!("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON SEQUENCES TO {role};"),
        format!("ALTER ROLE {role} SET default_transaction_read_only = on;"),
        format!("ALTER ROLE {role} SET statement_timeout = '{STATEMENT_TIMEOUT}';"),
        "REVOKE ALL ON FUNCTION pg_catalog.pg_sleep(double precision) FROM PUBLIC;".to_owned(),
        "REVOKE ALL ON FUNCTION pg_catalog.pg_terminate_backend(integer, bigint) FROM PUBLIC;"
            .to_owned(),
        format!("REVOKE ALL ON FUNCTION pg_catalog.pg_sleep(double precision) FROM {role};"),
        format!(
            "REVOKE ALL ON FUNCTION pg_catalog.pg_terminate_backend(integer, bigint) FROM {role};"
        ),
    ]);
    Ok(statements)
}

/// Applies every statement for the tables in `SCHEMA_TABLES`.
pub async fn grant(
    pool: &DbPool,
    database: &str,
    config: &ReadonlyConfig,
) -> Result<(), GrantError> {
    let name = &config.username;
    if !role::valid_role(name) {
        return Err(GrantError::InvalidIdentifier);
    }
    let quoted = quote(name)?;
    let mut table_grants = Vec::with_capacity(SCHEMA_TABLES.len());
    for table in SCHEMA_TABLES {
        let omitted: Vec<&str> = table
            .omitted_columns
            .iter()
            .map(|column| column.name)
            .collect();
        let columns = if omitted.is_empty() {
            Vec::new()
        } else {
            columns(pool, table.name).await?
        };
        table_grants.push(select_grant(name, table.name, &columns, &omitted)?);
    }

    let statements = statements(database, name, table_grants)?;
    let mut transaction = pool.begin().await?;
    sqlx::query("SET LOCAL search_path = pg_catalog")
        .execute(&mut *transaction)
        .await?;
    role::ensure(&mut transaction, database, name).await?;
    for statement in statements {
        sqlx::raw_sql(AssertSqlSafe(statement))
            .execute(&mut *transaction)
            .await?;
    }
    // PostgreSQL may only warn when the grantor lacks the required grant option.
    let isolated: bool = sqlx::query_scalar(
        "SELECT has_database_privilege($1, d.oid, 'CONNECT')
            AND has_database_privilege(current_user, d.oid, 'CONNECT')
            AND NOT EXISTS (
                SELECT FROM aclexplode(coalesce(d.datacl, acldefault('d', d.datdba)))
                WHERE grantee = 0 AND privilege_type = 'CONNECT'
            )
         FROM pg_database d WHERE datname=current_database()",
    )
    .bind(name)
    .fetch_one(&mut *transaction)
    .await?;
    if !isolated {
        return Err(GrantError::ConnectFailed);
    }
    sqlx::query(SET_PASSWORD)
        .bind(&config.password)
        .execute(&mut *transaction)
        .await
        .map_err(|_| GrantError::PasswordUpdate)?;
    sqlx::raw_sql(AssertSqlSafe(format!(
        "DO $$ BEGIN EXECUTE format('ALTER ROLE {quoted} PASSWORD %L',
         current_setting('migrate.readonly_password')); END $$;"
    )))
    .execute(&mut *transaction)
    .await
    .map_err(|_| GrantError::PasswordUpdate)?;
    transaction.commit().await?;
    Ok(())
}

async fn columns(pool: &DbPool, table: &str) -> Result<Vec<String>, GrantError> {
    let names = sqlx::query_scalar(
        "SELECT column_name::text FROM information_schema.columns \
         WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position",
    )
    .bind(table)
    .fetch_all(pool)
    .await?;
    Ok(names)
}

pub(super) fn quote(identifier: &str) -> Result<String, GrantError> {
    let mut chars = identifier.chars();
    let valid_start = chars
        .next()
        .is_some_and(|first| first.is_ascii_alphabetic() || first == '_');
    if identifier.len() <= 63
        && valid_start
        && chars.all(|rest| rest.is_ascii_alphanumeric() || rest == '_')
    {
        Ok(format!("\"{identifier}\""))
    } else {
        Err(GrantError::InvalidIdentifier)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sql() -> String {
        statements("chisel", "chisel_readonly", Vec::new())
            .expect("valid")
            .join("\n")
    }

    fn names(columns: &[&str]) -> Vec<String> {
        columns.iter().map(|column| (*column).to_owned()).collect()
    }

    #[test]
    fn includes_read_only_grants_and_session_limits() {
        let sql = sql();
        assert!(
            sql.contains(
                "GRANT CONNECT ON DATABASE \"chisel\" TO CURRENT_USER, \"chisel_readonly\""
            )
        );
        assert!(
            sql.contains("REVOKE SELECT ON ALL TABLES IN SCHEMA public FROM \"chisel_readonly\"")
        );
        assert!(sql.contains("REVOKE CONNECT ON DATABASE \"chisel\" FROM PUBLIC"));
        assert!(!sql.contains("GRANT SELECT ON TABLES"));
        assert!(sql.contains("default_transaction_read_only = on"));
        assert!(sql.contains("statement_timeout = '30s'"));
        assert!(
            sql.contains(
                "REVOKE ALL ON FUNCTION pg_catalog.pg_sleep(double precision) FROM PUBLIC"
            )
        );
    }

    #[test]
    fn grants_only_non_omitted_columns() {
        let statement = select_grant(
            "chisel_readonly",
            "users",
            &names(&["id", "token"]),
            &["token"],
        )
        .expect("valid");
        assert_eq!(
            statement,
            "GRANT SELECT (\"id\") ON public.\"users\" TO \"chisel_readonly\";"
        );
    }

    #[test]
    fn grants_full_table_when_nothing_is_omitted() {
        let statement =
            select_grant("chisel_readonly", "teams", &names(&["id"]), &[]).expect("valid");
        assert_eq!(
            statement,
            "GRANT SELECT ON TABLE public.\"teams\" TO \"chisel_readonly\";"
        );
    }

    #[test]
    fn rejects_unknown_omitted_columns() {
        let error = select_grant("chisel_readonly", "users", &names(&["id"]), &["token"])
            .expect_err("invalid");
        assert_eq!(
            error.to_string(),
            "database.readonly.unknown-omitted-column"
        );
    }

    #[test]
    fn rejects_omitting_every_column() {
        let error = select_grant("chisel_readonly", "users", &names(&["token"]), &["token"])
            .expect_err("invalid");
        assert_eq!(error.to_string(), "database.readonly.no-selectable-columns");
    }

    #[test]
    fn rejects_invalid_identifiers() {
        let error = select_grant("chisel_readonly", "bad-name", &names(&["id"]), &["id"])
            .expect_err("invalid");
        assert_eq!(error.to_string(), "database.readonly.invalid-identifier");
    }
}
