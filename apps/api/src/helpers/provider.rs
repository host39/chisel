//! Server-configured model calls. Neither response bodies nor transport errors are logged.
use crate::config::ai::{Connection, Protocol};
use base64::{Engine, engine::general_purpose::STANDARD};
use chisel_core::{DomainError, DomainResult};
use reqwest::{Client, RequestBuilder, redirect::Policy};
use serde_json::{Value, json};
use std::time::Duration;

fn unavailable() -> DomainError {
    DomainError::business_rule(
        "The model could not complete this request. Try again.",
        "PROVIDER_FAILED",
    )
}
pub const TEXT_PROVIDER_TIMEOUT: Duration = Duration::from_secs(60);
pub const IMAGE_PROVIDER_TIMEOUT: Duration = Duration::from_secs(120);

pub fn request(connection: &Connection, timeout: Duration) -> DomainResult<RequestBuilder> {
    let client = Client::builder()
        .redirect(Policy::none())
        .connect_timeout(Duration::from_secs(5))
        .timeout(timeout)
        .build()
        .map_err(|_| unavailable())?;
    let mut post = client.post(connection.endpoint.clone());
    if connection.protocol == Protocol::AnthropicMessages {
        post = post.header("anthropic-version", "2023-06-01");
        if let Some(key) = &connection.api_key {
            post = post.header("x-api-key", key)
        }
    } else if let Some(key) = &connection.api_key {
        post = post.bearer_auth(key)
    }
    Ok(post)
}
pub async fn receive(post: RequestBuilder, max: usize) -> DomainResult<Value> {
    let mut response = post.send().await.map_err(|_| unavailable())?;
    if !response.status().is_success() {
        return Err(unavailable());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| unavailable())? {
        if bytes.len() + chunk.len() > max {
            return Err(unavailable());
        }
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes).map_err(|_| unavailable())
}
pub async fn complete(
    connection: &Connection,
    prompt: &str,
    image: Option<&[u8]>,
) -> DomainResult<String> {
    let mut content = vec![json!({"type":"text","text":prompt})];
    if let Some(bytes) = image {
        let data = STANDARD.encode(bytes);
        content.push(match connection.protocol{
 Protocol::AnthropicMessages=>json!({"type":"image","source":{"type":"base64","media_type":"image/jpeg","data":data}}),
 Protocol::OpenaiChat=>json!({"type":"image_url","image_url":{"url":format!("data:image/jpeg;base64,{data}")}}),
 Protocol::OpenaiImages=>return Err(unavailable())
 });
    }
    let body = completion_body(connection.protocol, &connection.recipient.model, content)?;
    let response = receive(
        request(connection, TEXT_PROVIDER_TIMEOUT)?.json(&body),
        512 * 1024,
    )
    .await?;
    reply_text(connection.protocol, &response)
}

fn completion_body(protocol: Protocol, model: &str, content: Vec<Value>) -> DomainResult<Value> {
    let token_field = match protocol {
        Protocol::OpenaiChat => "max_completion_tokens",
        Protocol::AnthropicMessages => "max_tokens",
        Protocol::OpenaiImages => return Err(unavailable()),
    };
    Ok(json!({
        "model": model,
        (token_field): 8192,
        "messages": [{"role": "user", "content": content}],
    }))
}

fn reply_text(protocol: Protocol, response: &Value) -> DomainResult<String> {
    let text = match protocol {
        Protocol::OpenaiChat => response
            .pointer("/choices/0/message/content")
            .and_then(Value::as_str)
            .map(str::to_owned),
        Protocol::AnthropicMessages => response["content"].as_array().map(|blocks| {
            blocks
                .iter()
                .filter(|block| block["type"] == "text")
                .filter_map(|block| block["text"].as_str())
                .collect::<Vec<_>>()
                .join("")
        }),
        Protocol::OpenaiImages => return Err(unavailable()),
    }
    .filter(|text| !text.trim().is_empty())
    .ok_or_else(unavailable)?;
    let trimmed = text.trim();
    let clean = trimmed
        .strip_prefix("```json")
        .or_else(|| trimmed.strip_prefix("```"))
        .and_then(|v| v.strip_suffix("```"))
        .unwrap_or(trimmed);
    Ok(clean.trim().to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_text_blocks_after_thinking() {
        let response = json!({"content":[
            {"type":"thinking","thinking":"not a design"},
            {"type":"text","text":r#"{"room":"#},
            {"type":"text","text":"1}"}
        ]});
        assert_eq!(
            reply_text(Protocol::AnthropicMessages, &response).unwrap(),
            r#"{"room":1}"#
        );
        assert!(
            reply_text(
                Protocol::AnthropicMessages,
                &json!({"content":[
                    {"type":"thinking","thinking":"no answer"}
                ]})
            )
            .is_err()
        );
    }

    #[test]
    fn uses_each_protocols_completion_limit() {
        let openai = completion_body(Protocol::OpenaiChat, "reasoning", vec![]).unwrap();
        assert_eq!(openai["max_completion_tokens"], 8192);
        assert!(openai.get("max_tokens").is_none());
        let anthropic = completion_body(Protocol::AnthropicMessages, "reasoning", vec![]).unwrap();
        assert_eq!(anthropic["max_tokens"], 8192);
        assert!(anthropic.get("max_completion_tokens").is_none());
    }
}
