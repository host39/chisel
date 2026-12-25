use std::time::Duration;

use axum::extract::Request;
use axum::http::Method;
use axum::middleware::Next;
use axum::response::Response;
use chisel_middleware::{REQUEST_TIMEOUT, deadline::within};

use crate::helpers::provider::{IMAGE_PROVIDER_TIMEOUT, TEXT_PROVIDER_TIMEOUT};

fn limit(request: &Request) -> Duration {
    if request.method() != Method::POST {
        return REQUEST_TIMEOUT;
    }
    // Leave time after model calls to read the upload, validate and encode the result.
    let overhead = Duration::from_secs(30);
    match request.uri().path() {
        "/encrypted/ai/edit" => TEXT_PROVIDER_TIMEOUT * 2 + overhead,
        "/encrypted/ai/read-plan" | "/encrypted/ai/correct-plan" => {
            TEXT_PROVIDER_TIMEOUT + overhead
        }
        "/encrypted/ai/photograph" => IMAGE_PROVIDER_TIMEOUT + overhead,
        _ => REQUEST_TIMEOUT,
    }
}

pub async fn deadline(request: Request, next: Next) -> Response {
    let timeout = limit(&request);
    within(request, next, timeout).await
}
