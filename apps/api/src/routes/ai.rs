use axum::Json;
use axum::extract::State;
use chisel_contracts::{AiCapabilities, DetailsResponse, ErrorResponse};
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
async fn capabilities(State(state): State<AppState>) -> Json<DetailsResponse<AiCapabilities>> {
    Json(DetailsResponse {
        data: state.config.ai.capabilities(),
    })
}

#[cfg(test)]
mod tests {
    use axum::http::StatusCode;
    use chisel_database::Env;
    use serde_json::json;

    use crate::config::ai::Connections;
    use crate::helpers::testing::{app_with, config, get};

    const PATH: &str = "/ai/capabilities";

    #[tokio::test]
    async fn disabled_and_protected() {
        let mut settings = config();
        let response = get(app_with(settings.clone(), None), PATH).await;
        assert_eq!(
            response.body,
            json!({"data":{"chat":null,"vision":null,"image":null}})
        );
        settings.auth_disabled = false;
        assert_eq!(
            get(app_with(settings, None), PATH).await.status,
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
        let response = get(app_with(settings, None), PATH).await;
        assert_eq!(
            response.body,
            json!({"data":{"chat":null,"vision":{"provider":"Lab","model":"plan"},"image":null}})
        );
    }
}
