//! Request extractors that fail with the shared error body instead of axum's plain text.

use axum::body::Bytes;
use axum::extract::rejection::JsonRejection;
use axum::extract::{FromRequest, FromRequestParts, Path, Query, Request};
use axum::http::StatusCode;
use axum::http::request::Parts;
use chisel_core::DomainError;
use serde::de::DeserializeOwned;

use crate::error_handler::HttpError;

/// JSON request body. Use instead of `axum::Json` in handlers so malformed bodies get a `400`
/// with `code: VALIDATION_ERROR`, oversized bodies a `413`, and a missing content type a `415`.
#[derive(Clone, Copy, Debug, Default)]
pub struct JsonBody<T>(pub T);

impl<S, T> FromRequest<S> for JsonBody<T>
where
    S: Send + Sync,
    T: DeserializeOwned,
{
    type Rejection = HttpError;

    async fn from_request(request: Request, state: &S) -> Result<Self, Self::Rejection> {
        match axum::Json::<T>::from_request(request, state).await {
            Ok(axum::Json(value)) => Ok(Self(value)),
            Err(rejection) => {
                // Serde diagnostics can contain the submitted value and user-defined keys.
                let message = match rejection {
                    JsonRejection::JsonDataError(_) => {
                        "The JSON body does not match the expected fields or types."
                    }
                    JsonRejection::JsonSyntaxError(_) => "Request body contains invalid JSON.",
                    _ => "Could not read the JSON body.",
                };
                Err(reject(rejection.status(), message))
            }
        }
    }
}

/// The body as sent, for example an uploaded file. Use instead of `axum::body::Bytes` so an oversized
/// body gets a `413` with `code: PAYLOAD_TOO_LARGE`. `DefaultBodyLimit` on the route sets the limit.
#[derive(Clone, Debug, Default)]
pub struct RawBody(pub Bytes);

impl<S: Send + Sync> FromRequest<S> for RawBody {
    type Rejection = HttpError;

    async fn from_request(request: Request, state: &S) -> Result<Self, Self::Rejection> {
        match Bytes::from_request(request, state).await {
            Ok(bytes) => Ok(Self(bytes)),
            Err(rejection) => Err(reject(
                rejection.status(),
                "Could not read the request body.",
            )),
        }
    }
}

/// Path parameters. Use instead of `axum::extract::Path` so an id that does not parse gets a `400`
/// with `code: VALIDATION_ERROR`.
#[derive(Clone, Copy, Debug, Default)]
pub struct PathParams<T>(pub T);

impl<S, T> FromRequestParts<S> for PathParams<T>
where
    S: Send + Sync,
    T: DeserializeOwned + Send,
{
    type Rejection = HttpError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        match Path::<T>::from_request_parts(parts, state).await {
            Ok(Path(value)) => Ok(Self(value)),
            Err(rejection) if rejection.status().is_server_error() => {
                Err(HttpError::Domain(DomainError::internal(
                    "middleware.path.mismatched",
                    "Path extractor configuration is invalid",
                )))
            }
            Err(_) => Err(HttpError::Domain(DomainError::validation(
                "Invalid path parameter.",
            ))),
        }
    }
}

/// Query string. Use instead of `axum::extract::Query` so a value that does not parse gets a `400`
/// with `code: VALIDATION_ERROR`.
#[derive(Clone, Copy, Debug, Default)]
pub struct QueryParams<T>(pub T);

impl<S, T> FromRequestParts<S> for QueryParams<T>
where
    S: Send + Sync,
    T: DeserializeOwned,
{
    type Rejection = HttpError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        match Query::<T>::from_request_parts(parts, state).await {
            Ok(Query(value)) => Ok(Self(value)),
            Err(_) => Err(HttpError::Domain(DomainError::validation(
                "Invalid query parameter.",
            ))),
        }
    }
}

fn reject(status: StatusCode, reason: &'static str) -> HttpError {
    match status {
        StatusCode::PAYLOAD_TOO_LARGE => HttpError::status(
            StatusCode::PAYLOAD_TOO_LARGE,
            "Request body is too large.",
            "PAYLOAD_TOO_LARGE",
        ),
        StatusCode::UNSUPPORTED_MEDIA_TYPE => HttpError::status(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "Request body must be JSON (Content-Type: application/json).",
            "UNSUPPORTED_MEDIA_TYPE",
        ),
        _ => HttpError::Domain(DomainError::validation(reason)),
    }
}

#[cfg(test)]
mod tests {
    use axum::Router;
    use axum::body::Body;
    use axum::extract::DefaultBodyLimit;
    use axum::routing::{get, post};
    use http_body_util::BodyExt;
    use serde::Deserialize;
    use tower::ServiceExt;
    use tracing::instrument::WithSubscriber;

    use super::*;

    #[derive(Deserialize)]
    struct Input {
        title: String,
    }

    async fn send(content_type: &str, body: &'static str) -> (StatusCode, serde_json::Value) {
        let app = Router::new().route(
            "/",
            post(|JsonBody(input): JsonBody<Input>| async move { input.title }),
        );
        let request = Request::builder()
            .method("POST")
            .uri("/")
            .header("content-type", content_type)
            .body(Body::from(body))
            .expect("request");
        let response = app.oneshot(request).await.expect("response");
        let status = response.status();
        let bytes = response
            .into_body()
            .collect()
            .await
            .expect("body")
            .to_bytes();
        (status, serde_json::from_slice(&bytes).unwrap_or_default())
    }

    #[derive(Deserialize)]
    struct Page {
        limit: u32,
    }

    #[tokio::test]
    async fn rejects_path_and_query_values_as_validation_errors() {
        let app = Router::new()
            .route(
                "/items/{id}",
                get(|PathParams(id): PathParams<u32>| async move { id.to_string() }),
            )
            .route(
                "/items",
                get(|QueryParams(page): QueryParams<Page>| async move { page.limit.to_string() }),
            );
        for (uri, expected) in [
            ("/items/7", StatusCode::OK),
            ("/items/seven", StatusCode::BAD_REQUEST),
            ("/items?limit=7", StatusCode::OK),
            ("/items?limit=seven", StatusCode::BAD_REQUEST),
        ] {
            let request = Request::builder()
                .uri(uri)
                .body(Body::empty())
                .expect("request");
            let response = app.clone().oneshot(request).await.expect("response");
            assert_eq!(response.status(), expected, "{uri}");
            if expected == StatusCode::BAD_REQUEST {
                let bytes = response
                    .into_body()
                    .collect()
                    .await
                    .expect("body")
                    .to_bytes();
                let body: serde_json::Value = serde_json::from_slice(&bytes).expect("json");
                assert_eq!(body["code"], "VALIDATION_ERROR", "{uri}");
            }
        }
    }

    #[tokio::test]
    async fn rejects_oversized_bodies() {
        let app = Router::new()
            .route(
                "/json",
                post(|JsonBody(input): JsonBody<Input>| async move { input.title }),
            )
            .route("/raw", post(|RawBody(bytes): RawBody| async move { bytes }))
            .layer(DefaultBodyLimit::max(16));
        for (uri, body, expected) in [
            ("/raw", "sixteen bytes ok", StatusCode::OK),
            ("/raw", "seventeen bytes !", StatusCode::PAYLOAD_TOO_LARGE),
            (
                "/json",
                r#"{"title":"Hello"}"#,
                StatusCode::PAYLOAD_TOO_LARGE,
            ),
        ] {
            let request = Request::builder()
                .method("POST")
                .uri(uri)
                .header("content-type", "application/json")
                .body(Body::from(body))
                .expect("request");
            let response = app.clone().oneshot(request).await.expect("response");
            assert_eq!(response.status(), expected, "{uri}");
            let bytes = response
                .into_body()
                .collect()
                .await
                .expect("body")
                .to_bytes();
            if expected == StatusCode::OK {
                assert_eq!(bytes, body);
            } else {
                let json: serde_json::Value = serde_json::from_slice(&bytes).expect("json");
                assert_eq!(json["code"], "PAYLOAD_TOO_LARGE", "{uri}");
            }
        }
    }

    #[tokio::test]
    async fn accepts_valid_json() {
        let (status, _) = send("application/json", r#"{"title":"Hello"}"#).await;
        assert_eq!(status, StatusCode::OK);
    }

    #[tokio::test]
    async fn rejects_missing_fields_as_validation_errors() {
        let (status, body) = send("application/json", "{}").await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(body["code"], "VALIDATION_ERROR");
    }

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
        let response = app
            .oneshot(request)
            .with_subscriber(subscriber)
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        let body = response.into_body().collect().await.unwrap().to_bytes();
        let body: serde_json::Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(body["code"], "VALIDATION_ERROR");
        assert!(!body.to_string().contains("private-test-value"));
        let lines = String::from_utf8(log.lock().unwrap().clone()).unwrap();
        assert!(lines.contains("middleware.error.client"));
        assert!(!lines.contains("private-test-value"));
    }

    #[tokio::test]
    async fn rejects_other_content_types() {
        let (status, body) = send("text/plain", "{}").await;
        assert_eq!(status, StatusCode::UNSUPPORTED_MEDIA_TYPE);
        assert_eq!(body["code"], "UNSUPPORTED_MEDIA_TYPE");
    }
}
