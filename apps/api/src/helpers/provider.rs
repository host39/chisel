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
pub fn request(connection: &Connection) -> DomainResult<RequestBuilder> {
    let client = Client::builder()
        .redirect(Policy::none())
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(25))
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
    let body = json!({"model":connection.recipient.model,"max_tokens":4096,"messages":[{"role":"user","content":content}]});
    let response = receive(request(connection)?.json(&body), 512 * 1024).await?;
    let path = match connection.protocol {
        Protocol::OpenaiChat => "/choices/0/message/content",
        Protocol::AnthropicMessages => "/content/0/text",
        Protocol::OpenaiImages => return Err(unavailable()),
    };
    let text = response
        .pointer(path)
        .and_then(Value::as_str)
        .ok_or_else(unavailable)?
        .trim();
    let clean = text
        .strip_prefix("```json")
        .or_else(|| text.strip_prefix("```"))
        .and_then(|v| v.strip_suffix("```"))
        .unwrap_or(text);
    Ok(clean.trim().to_owned())
}
