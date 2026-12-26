//! Exercise the maintenance binary against its own disposable database.
use std::process::Command;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use chisel_core::BoxError;
use chisel_database::{
    DbConfig, DbPool, Env, config::connect_options, create_pool, operations::migrate,
};
use rsauth::opaque::{Login, Registration, generate_setup};
use rsauth::vault::{Identity, Keys, OsRandom, keys_of};
use rsauth::{AuthConfig, ClientInfo, EncryptionConfig, RsAuth, base64url::encode, bind_to_server};
use sqlx::{AssertSqlSafe, Connection, PgConnection};
use tower::ServiceExt;

const ORIGIN: &str = "https://chisel.example";
const SETUP: &str = "disposable-owner-setup-token";
const PASSWORD: &str = "disposable sign-in password";

async fn instance(pool: &DbPool, setup: &str, key: &str) -> Result<RsAuth, BoxError> {
    let settings = AuthConfig::builder()
        .public_url(ORIGIN)
        .setup_token(SETUP)
        .opaque_setup(setup)
        .encryption(EncryptionConfig::new(key)?)
        .build()?;
    Ok(RsAuth::builder()
        .pool(pool.clone())
        .config(settings)
        .build()
        .await?)
}

fn run(
    database: &str,
    current: &str,
    previous: &str,
    success: bool,
    expected: &str,
) -> Result<(), BoxError> {
    let output = Command::new(env!("CARGO_BIN_EXE_server"))
        .arg("reseal")
        .env("DB_NAME", database)
        .env("AUTH_ENCRYPTION_KEY", current)
        .env("AUTH_ENCRYPTION_KEY_PREVIOUS", previous)
        .output()?;
    let log = format!(
        "{}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    for secret in [current, previous] {
        assert!(secret.is_empty() || !log.contains(secret));
    }
    assert_eq!(output.status.success(), success);
    assert!(log.contains(expected));
    Ok(())
}

#[test]
fn requires_distinct_keys() -> Result<(), BoxError> {
    let key = encode(&[1; 32]);
    for previous in ["", key.as_str()] {
        run(
            "unused",
            &key,
            previous,
            false,
            "AUTH_ENCRYPTION_KEY_PREVIOUS",
        )?;
    }
    Ok(())
}

async fn replace(config: &DbConfig) -> Result<(), BoxError> {
    let pool = create_pool(config);
    migrate::prepare(&pool, true).await?;
    let setup = generate_setup();
    let (previous, current) = (encode(&[1; 32]), encode(&[2; 32]));
    let client = ClientInfo::new(None, "chisel-reseal");
    let keys = Keys::generate(&mut OsRandom);
    {
        let auth = instance(&pool, &setup, &previous).await?;
        let opaque = auth.opaque().expect("password sign-in");
        let (registration, request) = Registration::start(PASSWORD)?;
        let step = opaque.register_start("owner", &request).await?;
        let record = registration.finish(PASSWORD, &step.response)?;
        let owner = opaque
            .register_finish(
                step.token.expose(),
                "Owner",
                Some(SETUP),
                &record.upload,
                &client,
            )
            .await?;
        let identity = Identity::generate(&mut OsRandom, &owner.user.id.to_string())?;
        let vault = keys.create(
            &mut OsRandom,
            &identity,
            vec![],
            Some(auth.vault().server_key()),
            1,
        )?;
        let request = Request::post("/auth/vault")
            .header("Content-Type", "application/json")
            .header("Authorization", format!("Bearer {}", owner.token.expose()))
            .body(Body::from(serde_json::to_vec(&vault)?))?;
        let router = auth.router::<()>().split_for_parts().0;
        assert_eq!(router.oneshot(request).await?.status(), StatusCode::CREATED);
    }
    let database = &config.database;
    run(
        database,
        &current,
        &encode(&[3; 32]),
        false,
        "unreadable=2 remaining=2",
    )?;
    run(
        database,
        &current,
        &previous,
        true,
        "resealed=2 unreadable=0 remaining=0",
    )?;
    run(
        database,
        &current,
        &previous,
        true,
        "resealed=0 unreadable=0 remaining=0",
    )?;

    // No previous key or session in this instance. Sign in again and open the same vault.
    let auth = instance(&pool, &setup, &current).await?;
    let opaque = auth.opaque().expect("password sign-in");
    let (login, request) = Login::start(PASSWORD)?;
    let step = opaque.login_start("owner", &request, &client).await?;
    let logged = login.finish(PASSWORD, &step.response)?;
    let proof = bind_to_server(ORIGIN, &encode(&logged.session_key));
    let owner = opaque
        .login_finish(step.token.expose(), &logged.finalization, &proof, &client)
        .await?
        .session()
        .expect("signed in");
    let principal = auth.service().verify(owner.token.expose()).await?;
    let same = auth
        .vault()
        .open_for(principal.user_id, "reseal verification", |key| async move {
            Ok::<_, rsauth::AuthError>(
                keys_of(&key).expect("account key").export() == keys.export(),
            )
        })
        .await?;
    assert!(same);
    pool.close().await;
    Ok(())
}

#[tokio::test]
#[ignore = "requires a disposable PostgreSQL cluster with database creation privileges"]
async fn owner_can_sign_in_and_open_the_vault_after_replacement() -> Result<(), BoxError> {
    let mut config = DbConfig::parse(&Env::load())?;
    let mut admin = PgConnection::connect_with(&connect_options(&config)).await?;
    let id: uuid::Uuid = sqlx::query_scalar("SELECT gen_random_uuid()")
        .fetch_one(&mut admin)
        .await?;
    let database = format!("reseal_{}", id.simple());
    sqlx::raw_sql(AssertSqlSafe(format!("CREATE DATABASE {database}")))
        .execute(&mut admin)
        .await?;
    config.database = database.clone();
    let result = replace(&config).await;
    sqlx::raw_sql(AssertSqlSafe(format!(
        "DROP DATABASE {database} WITH (FORCE)"
    )))
    .execute(&mut admin)
    .await?;
    result
}
