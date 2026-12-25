//! Helpers for colocated route tests.

use std::convert::Infallible;
use std::future::ready;
use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::http::{HeaderMap, Request, StatusCode};
use chisel_core::{BoxError, Environment, LogLevel};
use chisel_database::{DbConfig, DbSsl};
use futures_util::{StreamExt, stream};
use http_body_util::BodyExt;
use rsauth::base64url::encode;
use rsauth::testing::{FakeOpaque, Fakes};
use rsauth::{AuthConfig, EncryptionConfig, RsAuth, Signups, opaque};
use serde_json::{Value, json};
use tower::ServiceExt;

use crate::config::AppConfig;
use crate::{AppDependencies, create_app};

/// Local config whose database is unreachable (port 1), so readiness reports `down`.
pub fn config() -> AppConfig {
    AppConfig {
        ai: Default::default(),
        environment: Environment::Local,
        host: "127.0.0.1".to_owned(),
        port: 3000,
        log_level: LogLevel::Error,
        auth_disabled: true,
        auto_migrate: false,
        cors_allowed_origins: Vec::new(),
        db: DbConfig {
            host: "127.0.0.1".to_owned(),
            port: 1,
            database: "test".to_owned(),
            username: "postgres".to_owned(),
            password: "postgres".to_owned(),
            ssl: DbSsl::Disabled,
            pool_max: 1,
            connection_timeout: Duration::from_millis(500),
        },
    }
}

pub fn app_with(config: AppConfig, auth: Option<RsAuth>) -> Router {
    let db = chisel_database::create_pool(&config.db);
    create_app(AppDependencies { config, db, auth })
}

pub fn app() -> Router {
    app_with(config(), None)
}

pub struct TestResponse {
    pub status: StatusCode,
    pub headers: HeaderMap,
    pub body: Value,
}

pub async fn send(app: Router, request: Request<Body>) -> TestResponse {
    let response = app.oneshot(request).await.expect("infallible router");
    let status = response.status();
    let headers = response.headers().clone();
    let bytes = response
        .into_body()
        .collect()
        .await
        .expect("body")
        .to_bytes();
    TestResponse {
        status,
        headers,
        body: serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    }
}

pub async fn get(app: Router, uri: &str) -> TestResponse {
    let request = Request::builder()
        .uri(uri)
        .body(Body::empty())
        .expect("request");
    send(app, request).await
}

/// Sends `request` and signs its account out while half of the body is on the way. The server has to
/// refuse it.
pub async fn sign_out_during(app: &Router, request: Request<Body>) {
    let logout = Request::post("/auth/logout")
        .header("Authorization", request.headers()["Authorization"].clone())
        .body(Body::empty())
        .expect("request");
    let (parts, body) = request.into_parts();
    let mut first = body.collect().await.expect("body").to_bytes();
    let rest = first.split_off(first.len() / 2);
    let signing_out = app.clone();
    let rest = async move {
        let reply = send(signing_out, logout).await;
        assert_eq!(reply.status, StatusCode::NO_CONTENT, "{}", reply.body);
        Ok::<_, Infallible>(rest)
    };
    let body = stream::once(ready(Ok(first))).chain(stream::once(rest));
    let held = Request::from_parts(parts, Body::from_stream(body));
    let reply = send(app.clone(), held).await;
    assert_eq!(reply.status, StatusCode::UNAUTHORIZED, "{}", reply.body);
}

const TEST_SETUP: &str = "local-test-setup-token";
const PUBLIC_URL: &str = "https://chisel.example.com";

pub async fn protected_app(mut config: AppConfig) -> Router {
    config.auth_disabled = false;
    let settings = AuthConfig::builder()
        .public_url(PUBLIC_URL)
        .setup_token(TEST_SETUP)
        .opaque_setup(Fakes::SETUP)
        .vault(true)
        .build()
        .unwrap();
    let auth = RsAuth::builder()
        .ports(Fakes::new().ports())
        .config(settings)
        .build()
        .await
        .unwrap();
    app_with(config, Some(auth))
}

/// Exercise the provider's registration endpoints using its in-memory test client.
pub async fn register(app: &Router) -> String {
    let post = |path: &str, body: Value| {
        let request = Request::post(path)
            .header("Content-Type", "application/json")
            .body(Body::from(body.to_string()))
            .unwrap();
        send(app.clone(), request)
    };
    let start = post(
        "/auth/opaque/register/start",
        json!({
            "username": "owner",
            "registrationRequest": encode(&FakeOpaque::request()),
        }),
    )
    .await;
    assert_eq!(start.status, StatusCode::OK);
    let response = post(
        "/auth/opaque/register/finish",
        json!({
            "registration": start.body["data"]["registration"],
            "displayName": "Owner",
            "setupToken": TEST_SETUP,
            "registrationRecord": encode(&FakeOpaque::upload("test-account-password")),
        }),
    )
    .await;
    assert_eq!(response.status, StatusCode::CREATED);
    response.body["data"]["token"].as_str().unwrap().to_owned()
}

pub async fn signed_in(app: &Router, path: &str, token: &str) -> TestResponse {
    let request = Request::get(path)
        .header("Authorization", format!("Bearer {token}"))
        .body(Body::empty())
        .unwrap();
    send(app.clone(), request).await
}

/// An account in the real database: the whole app, its session token and its id.
pub async fn stored_account(mut config: AppConfig) -> Result<(Router, String, String), BoxError> {
    config.auth_disabled = false;
    let settings = AuthConfig::builder()
        .public_url(PUBLIC_URL)
        .setup_token(TEST_SETUP)
        .opaque_setup(rsauth::opaque::generate_setup())
        .registration(Signups::Open)
        .encryption(EncryptionConfig::new(
            "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc",
        )?)
        .vault(true)
        .build()?;
    let auth = RsAuth::builder()
        .pool(chisel_database::create_pool(&config.db))
        .config(settings)
        .build()
        .await?;
    let app = app_with(config, Some(auth));
    let password = "correct horse battery staple";
    let (registration, request) = opaque::Registration::start(password)?;
    let random = rsauth::UserId::generate().to_string();
    let username = format!("owner_{}", &random[24..]);
    let start = call(
        &app,
        "",
        "POST",
        "/auth/opaque/register/start",
        json!({"username": username, "registrationRequest": encode(&request)}),
    )
    .await;
    let response = start.body["data"]["registrationResponse"].as_str();
    let answer = rsauth::base64url::decode(response.ok_or_else(|| start.body.to_string())?)
        .ok_or("bad response")?;
    let record = registration.finish(password, &answer)?;
    let finish = call(
        &app,
        "",
        "POST",
        "/auth/opaque/register/finish",
        json!({
            "registration": start.body["data"]["registration"],
            "displayName": "Owner",
            "setupToken": TEST_SETUP,
            "registrationRecord": encode(&record.upload),
        }),
    )
    .await;
    let data = &finish.body["data"];
    let token = data["token"]
        .as_str()
        .ok_or_else(|| finish.body.to_string())?
        .to_owned();
    let user = data["user"]["id"].as_str().ok_or("no user")?.to_owned();
    Ok((app, token, user))
}

/// One JSON request, signed in when `token` is not empty.
pub async fn call(
    app: &Router,
    token: &str,
    method: &str,
    path: &str,
    body: Value,
) -> TestResponse {
    let mut request = Request::builder()
        .method(method)
        .uri(path)
        .header("Content-Type", "application/json");
    if !token.is_empty() {
        request = request.header("Authorization", format!("Bearer {token}"));
    }
    let body = if body.is_null() {
        Body::empty()
    } else {
        Body::from(body.to_string())
    };
    send(app.clone(), request.body(body).expect("request")).await
}
