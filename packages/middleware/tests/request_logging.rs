//! A separate test binary gives the log capture one process-wide subscriber.

use axum::{
    Router,
    body::Body,
    http::{Request, StatusCode},
    routing::post,
};
use chisel_middleware::extract::JsonBody;
use http_body_util::BodyExt;
use serde::Deserialize;
use tower::ServiceExt;

#[tokio::test]
async fn malformed_json_does_not_log_submitted_values() {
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
    let lines = String::from_utf8(log.lock().unwrap().clone()).unwrap();
    assert!(lines.contains("middleware.error.client"));
    assert!(!lines.contains("private-test-value"));
}
