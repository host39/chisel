//! Helpers for colocated route tests.

use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::http::{HeaderMap, Request, StatusCode};
use chisel_core::{Environment, LogLevel};
use chisel_database::{DbConfig, DbSsl};
use http_body_util::BodyExt;
use rsauth::base64url::encode;
use rsauth::testing::{FakeOpaque, Fakes};
use rsauth::{AuthConfig, RsAuth};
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

const TEST_SETUP: &str = "local-test-setup-token";

pub async fn protected_app(mut config: AppConfig) -> Router {
    config.auth_disabled = false;
    let settings = AuthConfig::builder()
        .setup_token(TEST_SETUP)
        .opaque_setup(Fakes::SETUP)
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
