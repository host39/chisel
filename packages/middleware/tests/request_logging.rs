//! A separate test binary gives the log capture one process-wide subscriber.

use axum::{
    Router,
    body::Body,
    http::{Request, StatusCode},
    response::IntoResponse,
    routing::post,
};
use chisel_core::DomainError;
use chisel_middleware::{HttpError, extract::JsonBody};
use http_body_util::BodyExt;
use serde::Deserialize;
use tower::ServiceExt;

#[tokio::test]
async fn submitted_values_and_upstream_errors_stay_private() {
    use std::{io::Write, sync::Mutex};

    struct Capture(std::sync::Arc<Mutex<Vec<u8>>>);
    impl Write for Capture {
        fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
            self.0.lock().unwrap().write(bytes)
        }

        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    let log = std::sync::Arc::new(Mutex::new(Vec::new()));
    let captured = log.clone();
    let subscriber = tracing_subscriber::fmt()
        .without_time()
        .with_ansi(false)
        .with_writer(move || Capture(captured.clone()))
        .finish();

    #[derive(Deserialize)]
    struct Invoice {
        count: u32,
    }
    let app = Router::new().route(
        "/",
        post(|JsonBody(input): JsonBody<Invoice>| async move { input.count.to_string() }),
    );
    let request = Request::builder()
        .method("POST")
        .uri("/")
        .header("content-type", "application/json")
        .body(Body::from(r#"{"count":"private-test-value"}"#))
        .unwrap();
    tracing::subscriber::set_global_default(subscriber).expect("one subscriber for this binary");
    let response = app.oneshot(request).await.unwrap();
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    let body = response.into_body().collect().await.unwrap().to_bytes();
    let body: serde_json::Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(body["code"], "VALIDATION_ERROR");
    assert!(!body.to_string().contains("private-test-value"));
    let response = HttpError::from(DomainError::internal(
        "provider.response.failed",
        "private-image-description",
    ))
    .into_response();
    assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    assert!(!String::from_utf8_lossy(&bytes).contains("private-image-description"));
    let lines = String::from_utf8(log.lock().unwrap().clone()).unwrap();
    assert!(lines.contains("middleware.error.client"));
    assert!(lines.contains("provider.response.failed"));
    assert!(!lines.contains("private-image-description"));
    assert!(!lines.contains("private-test-value"));
}
