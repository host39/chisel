//! Roles are cluster-wide. Only rotate a role provisioned for this database.
use sqlx::{AssertSqlSafe, PgConnection};

use crate::operations::readonly::grant::{GrantError, quote};

pub(crate) fn valid_role(name: &str) -> bool {
    let lowercase = name.to_ascii_lowercase();
    quote(name).is_ok()
        && !lowercase.starts_with("pg_")
        && !matches!(lowercase.as_str(), "public" | "none")
}

// A database ACL is a shared dependency (dbid = 0), while permissions on objects
// inside it have that database's OID in dbid. PUBLIC access creates no per-role
// entry. Never use effective CONNECT alone to infer that a role belongs here.
const REUSABLE: &str = r"
    SELECT r.rolcanlogin AND NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole
           OR r.rolreplication OR r.rolbypassrls)
       AND r.rolname <> current_user AND r.rolname <> session_user
       AND shobj_description(r.oid, 'pg_authid') IS NOT DISTINCT FROM $2
       AND NOT EXISTS (
           SELECT FROM pg_auth_members m
           WHERE m.member = r.oid OR (m.roleid = r.oid AND NOT (
               m.member = current_user::regrole AND m.admin_option
               AND NOT m.inherit_option AND NOT m.set_option
           ))
       )
       AND NOT EXISTS (
           SELECT FROM pg_db_role_setting s
           WHERE s.setrole = r.oid AND s.setdatabase <> 0 AND s.setdatabase <> d.oid
       )
       AND NOT EXISTS (
           SELECT FROM pg_shdepend dep
           WHERE dep.refclassid = 'pg_authid'::regclass AND dep.refobjid = r.oid
             AND NOT (dep.deptype = 'a' AND (
                dep.dbid = d.oid
                OR (dep.dbid = 0 AND dep.classid = 'pg_database'::regclass AND dep.objid = d.oid)
             ))
       )
    FROM pg_roles r CROSS JOIN pg_database d
    WHERE r.rolname = $1 AND d.datname = current_database()
";

pub(super) async fn ensure(
    connection: &mut PgConnection,
    database: &str,
    name: &str,
) -> Result<(), GrantError> {
    let oid: i64 = sqlx::query_scalar(
        "SELECT oid::bigint FROM pg_database WHERE datname=current_database() AND datname=$1",
    )
    .bind(database)
    .fetch_optional(&mut *connection)
    .await?
    .ok_or(GrantError::WrongDatabase)?;
    let marker = format!("chisel.readonly.database.{oid}");
    match sqlx::query_scalar::<_, bool>(REUSABLE)
        .bind(name)
        .bind(&marker)
        .fetch_optional(&mut *connection)
        .await?
    {
        Some(true) => Ok(()),
        Some(false) => Err(GrantError::UnsafeRole),
        None => {
            // A concurrent creator must fail the transaction, never adopt its role.
            let role = quote(name)?;
            sqlx::raw_sql(AssertSqlSafe(format!(
                "CREATE ROLE {role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
                 COMMENT ON ROLE {role} IS '{marker}';"
            ))).execute(connection).await?;
            Ok(())
        }
    }
}
