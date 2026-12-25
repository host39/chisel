use axum::extract::State;
use axum::{Extension, Json};
use chisel_contracts::{AiCapabilities, DetailsResponse, ErrorResponse};
use chisel_middleware::UserId;
use utoipa_axum::router::OpenApiRouter;
use utoipa_axum::routes;

use crate::config::AppState;

pub fn router() -> OpenApiRouter<AppState> {
    OpenApiRouter::new().routes(routes!(capabilities))
}

#[utoipa::path(
    get,
    path = "/ai/capabilities",
    tag = "ai",
    responses(
        (status = OK, description = "Configured recipients by role", body = DetailsResponse<AiCapabilities>),
        (status = UNAUTHORIZED, description = "Authentication required", body = ErrorResponse)
    )
)]
async fn capabilities(
    State(state): State<AppState>,
    _: Extension<UserId>,
) -> Json<DetailsResponse<AiCapabilities>> {
    Json(DetailsResponse {
        data: state.config.ai.capabilities(),
    })
}

#[cfg(test)]
mod tests {
    use axum::body::Body;
    use axum::http::{Request, StatusCode};
    use chisel_database::Env;
    use serde_json::json;

    use crate::config::ai::Connections;
    use crate::helpers::testing::{config, get, protected_app, register, send, signed_in};

    const PATH: &str = "/ai/capabilities";

    #[tokio::test]
    async fn disabled_and_protected() {
        let app = protected_app(config()).await;
        let response = signed_in(&app, PATH, &register(&app).await).await;
        assert_eq!(
            response.body,
            json!({"data":{"chat":null,"vision":null,"image":null}})
        );
        let response = get(protected_app(config()).await, PATH).await;
        assert_eq!(response.status, StatusCode::UNAUTHORIZED);
        assert_eq!(
            response.body["requestId"],
            response.headers["x-request-id"].to_str().unwrap()
        );
    }

    #[tokio::test]
    async fn revoked_session_loses_access_immediately() {
        let app = protected_app(config()).await;
        let token = register(&app).await;
        assert_eq!(signed_in(&app, PATH, &token).await.status, StatusCode::OK);
        let logout = Request::post("/auth/logout")
            .header("Authorization", format!("Bearer {token}"))
            .body(Body::empty())
            .unwrap();
        assert_eq!(
            send(app.clone(), logout).await.status,
            StatusCode::NO_CONTENT
        );
        assert_eq!(
            signed_in(&app, PATH, &token).await.status,
            StatusCode::UNAUTHORIZED
        );
    }

    #[tokio::test]
    async fn returns_only_the_recipient() {
        let mut settings = config();
        let input = br#"{"vision":{"provider":"Lab","model":"plan","endpoint":"https://private.example/v1/messages","protocol":"anthropic-messages","apiKeyEnv":"VISION_KEY"}}"#;
        settings.ai =
            Connections::parse(input, &Env::from([("VISION_KEY", "secret-value")])).unwrap();
        assert!(!format!("{:?}", settings.ai).contains("secret-value"));
        let app = protected_app(settings).await;
        let response = signed_in(&app, PATH, &register(&app).await).await;
        assert_eq!(
            response.body,
            json!({"data":{"chat":null,"vision":{"provider":"Lab","model":"plan"},"image":null}})
        );
    }
}
