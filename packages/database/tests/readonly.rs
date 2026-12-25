//! Run only on a disposable Postgres service with database and role creation privileges.
use std::process::Command;

use chisel_core::BoxError;
use chisel_database::{DbConfig, Env, config::connect_options};
use sqlx::{AssertSqlSafe, Connection, PgConnection};

fn migrate(database: &str, role: &str, password: &str, success: bool) -> Result<(), BoxError> {
    let output = Command::new(env!("CARGO_BIN_EXE_migrate"))
        .env("DB_NAME", database)
        .env("DB_READONLY_USER", role)
        .env("DB_READONLY_PASSWORD", password)
        .output()?;
    let log = format!(
        "{}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    assert!(password.is_empty() || !log.contains(password));
    assert_eq!(output.status.success(), success, "{log}");
    if !success {
        assert!(log.contains("database.readonly.unsafe-role"), "{log}");
    }
    Ok(())
}

async fn connect(
    config: &DbConfig,
    database: &str,
    role: &str,
    password: &str,
) -> Result<PgConnection, sqlx::Error> {
    PgConnection::connect_with(
        &connect_options(config)
            .database(database)
            .username(role)
            .password(password),
    )
    .await
}

async fn check_reader(
    config: &DbConfig,
    database: &str,
    other: &str,
    role: &str,
    password: &str,
) -> Result<(), BoxError> {
    let mut reader = connect(config, database, role, password).await?;
    let settings: (String, String) = sqlx::query_as(
        "SELECT current_setting('transaction_read_only'), current_setting('statement_timeout')",
    )
    .fetch_one(&mut reader)
    .await?;
    assert_eq!(settings, ("on".into(), "30s".into()));
    sqlx::query("SELECT id FROM encrypted_records LIMIT 1")
        .execute(&mut reader)
        .await?;
    let denied = sqlx::query("SELECT sealed FROM encrypted_records LIMIT 1")
        .execute(&mut reader)
        .await
        .expect_err("private column");
    assert_eq!(
        denied.as_database_error().and_then(|e| e.code()).as_deref(),
        Some("42501")
    );
    reader.close().await?;
    let denied = connect(config, other, role, password)
        .await
        .expect_err("other database");
    assert_eq!(
        denied.as_database_error().and_then(|e| e.code()).as_deref(),
        Some("42501")
    );
    Ok(())
}

#[tokio::test]
#[ignore = "requires an isolated PostgreSQL cluster with permission to create databases and roles"]
async fn each_reader_opens_only_its_application_database() -> Result<(), BoxError> {
    let config = DbConfig::parse(&Env::load())?;
    let mut admin = PgConnection::connect_with(&connect_options(&config)).await?;
    let suffix: uuid::Uuid = sqlx::query_scalar("SELECT gen_random_uuid()")
        .fetch_one(&mut admin)
        .await?;
    let first = format!("first_{}", suffix.simple());
    let second = format!("second_{}", suffix.simple());
    let first_role = format!("{first}_readonly");
    let second_role = format!("{second}_report");
    let runtime = format!("runtime_{}", suffix.simple());
    for name in [&first, &second] {
        sqlx::raw_sql(AssertSqlSafe(format!("CREATE DATABASE {name}")))
            .execute(&mut admin)
            .await?;
    }
    sqlx::raw_sql(AssertSqlSafe(format!(
        "CREATE ROLE {runtime} LOGIN PASSWORD 'runtime-test'; GRANT CONNECT ON DATABASE {first} TO {runtime}"
    )))
    .execute(&mut admin)
    .await?;

    let password = r"pa'ss\'$$";
    migrate(&first, "", "", true)?;
    migrate(&first, &runtime, "do-not-replace", false)?;
    // A skip or an unsafe override must leave the named runtime account and PUBLIC intact.
    let still_public: bool=sqlx::query_scalar(
        "SELECT EXISTS(SELECT FROM pg_database d, aclexplode(coalesce(d.datacl,acldefault('d', d.datdba)))
        WHERE d.datname=$1 AND grantee=0 AND privilege_type='CONNECT')"
    ).bind(&first).fetch_one(&mut admin).await?;
    assert!(still_public);
    migrate(&first, "", password, true)?;
    migrate(&second, &second_role, "second-pass", true)?;
    migrate(&second, &first_role, "overlap", false)?;
    check_reader(&config, &first, &second, &first_role, password).await?;
    check_reader(&config, &second, &first, &second_role, "second-pass").await?;
    connect(&config, &first, &runtime, "runtime-test")
        .await?
        .close()
        .await?;

    // An explicit grant in another database blocks rotation even on the original database.
    sqlx::raw_sql(AssertSqlSafe(format!(
        "GRANT CONNECT ON DATABASE {second} TO {first_role}"
    )))
    .execute(&mut admin)
    .await?;
    migrate(&first, "", "do-not-rotate", false)?;
    sqlx::raw_sql(AssertSqlSafe(format!(
        "REVOKE CONNECT ON DATABASE {second} FROM {first_role}"
    )))
    .execute(&mut admin)
    .await?;
    check_reader(&config, &first, &second, &first_role, password).await?;
    // A table grant in the other database is unsafe even without CONNECT there.
    let mut other = PgConnection::connect_with(&connect_options(&config).database(&second)).await?;
    sqlx::raw_sql(AssertSqlSafe(format!(
        "GRANT SELECT (id) ON encrypted_records TO {first_role}"
    )))
    .execute(&mut other)
    .await?;
    migrate(&first, "", "do-not-rotate", false)?;
    sqlx::raw_sql(AssertSqlSafe(format!(
        "REVOKE SELECT (id) ON encrypted_records FROM {first_role}"
    )))
    .execute(&mut other)
    .await?;
    other.close().await?;
    check_reader(&config, &first, &second, &first_role, password).await?;
    migrate(&first, "", "updated-pass", true)?;
    check_reader(&config, &first, &second, &first_role, "updated-pass").await?;
    for name in [&first, &second] {
        sqlx::raw_sql(AssertSqlSafe(format!("DROP DATABASE {name}")))
            .execute(&mut admin)
            .await?;
    }
    sqlx::raw_sql(AssertSqlSafe(format!(
        "DROP ROLE {first_role}, {second_role}, {runtime}"
    )))
    .execute(&mut admin)
    .await?;
    Ok(())
}
