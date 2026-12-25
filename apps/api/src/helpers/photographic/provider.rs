use base64::{Engine, engine::general_purpose::STANDARD};
use chisel_core::DomainResult;
use reqwest::multipart::{Form, Part};
use serde_json::{Value, json};

use crate::{
    config::ai::{Connection, Protocol},
    helpers::{
        photographic::rejected,
        provider::{IMAGE_PROVIDER_TIMEOUT, receive, request},
    },
};

pub(super) struct Inputs {
    pub prompt: String,
    pub frames: Vec<Vec<u8>>,
    pub mask: Option<Vec<u8>>,
}

pub(super) struct Output {
    pub image: Vec<u8>,
    pub served: Option<String>,
}

fn part(bytes: Vec<u8>, name: String) -> DomainResult<Part> {
    Part::bytes(bytes)
        .file_name(name)
        .mime_str("image/png")
        .map_err(|_| rejected())
}

fn multipart(input: Inputs, model: &str) -> DomainResult<Form> {
    let mut form = Form::new()
        .text("model", model.to_owned())
        .text("prompt", input.prompt)
        .text("size", "1024x1024");
    let field = if input.frames.len() > 1 {
        "image[]"
    } else {
        "image"
    };
    for (i, image) in input.frames.into_iter().enumerate() {
        form = form.part(field, part(image, format!("input-{i}.png"))?);
    }
    if let Some(mask) = input.mask {
        form = form.part("mask", part(mask, "mask.png".to_owned())?)
    }
    Ok(form)
}

fn chat(input: Inputs, model: &str) -> Value {
    let mut content = vec![json!({"type":"text","text":input.prompt})];
    for image in input.frames.into_iter().chain(input.mask) {
        let data = STANDARD.encode(image);
        content.push(
            json!({"type":"image_url","image_url":{"url":format!("data:image/png;base64,{data}")}}),
        );
    }
    json!({"model":model,"modalities":["image","text"],"messages":[{"role":"user","content":content}]})
}

fn extract(connection: &Connection, body: &Value) -> DomainResult<Output> {
    let encoded = match connection.protocol {
        Protocol::OpenaiImages => body.pointer("/data/0/b64_json").and_then(Value::as_str),
        Protocol::OpenaiChat => {
            let message = body.pointer("/choices/0/message").ok_or_else(rejected)?;
            let url = message
                .pointer("/images/0/image_url/url")
                .or_else(|| {
                    message["content"]
                        .as_array()?
                        .iter()
                        .find_map(|part| part.pointer("/image_url/url"))
                })
                .and_then(Value::as_str)
                .ok_or_else(rejected)?;
            url.strip_prefix("data:image/png;base64,")
                .or_else(|| url.strip_prefix("data:image/jpeg;base64,"))
        }
        Protocol::AnthropicMessages => None,
    }
    .ok_or_else(rejected)?;
    // Never follow a returned URL. Keep transport details and unsafe provider
    // metadata out of both the database and the client response.
    let image = STANDARD.decode(encoded).map_err(|_| rejected())?;
    let served = body["model"]
        .as_str()
        .filter(|model| {
            !model.is_empty()
                && model.len() <= 160
                && model
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"._-/:@".contains(&c))
                && !connection
                    .api_key
                    .as_ref()
                    .is_some_and(|key| model.contains(key))
        })
        .map(str::to_owned);
    Ok(Output { image, served })
}

pub(super) async fn generate(connection: &Connection, input: Inputs) -> DomainResult<Output> {
    let post = request(connection, IMAGE_PROVIDER_TIMEOUT)?;
    let model = &connection.recipient.model;
    let post = match connection.protocol {
        Protocol::OpenaiChat => post.json(&chat(input, model)),
        Protocol::OpenaiImages => post.multipart(multipart(input, model)?),
        Protocol::AnthropicMessages => return Err(rejected()),
    };
    let body = receive(post, 16 * 1024 * 1024).await?;
    extract(connection, &body)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{Json, Router, body::Bytes, http::HeaderMap, routing::post};
    use chisel_contracts::Recipient;
    use tokio::net::TcpListener;

    fn connection(protocol: Protocol, endpoint: &str) -> Connection {
        Connection {
            protocol,
            endpoint: endpoint.parse().unwrap(),
            api_key: Some("mock-token".into()),
            recipient: Recipient {
                provider: "mock".into(),
                model: "requested".into(),
            },
        }
    }

    #[tokio::test]
    async fn both_wire_formats_use_masks_and_inline_images() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let endpoint = format!("http://{}/edit", listener.local_addr().unwrap());
        async fn edit(headers: HeaderMap, bytes: Bytes) -> Json<Value> {
            assert_eq!(headers["authorization"], "Bearer mock-token");
            if headers["content-type"] == "application/json" {
                let body: Value = serde_json::from_slice(&bytes).unwrap();
                assert_eq!(body["model"], "requested");
                let content = &body["messages"][0]["content"];
                assert_eq!(content.as_array().unwrap().len(), 4);
                assert_eq!(content[3]["image_url"]["url"], "data:image/png;base64,Aw==");
                let image = json!({"image_url":{"url":"data:image/png;base64,AQID"}});
                Json(json!({"model":"served","choices":[{"message":{"images":[image]}}]}))
            } else {
                let data = String::from_utf8_lossy(&bytes);
                assert!(data.contains("requested"));
                assert_eq!(data.matches("name=\"image[]\"").count(), 2);
                assert!(data.contains("name=\"mask\""));
                Json(json!({"model":"served","data":[{"b64_json":"AQID"}]}))
            }
        }
        let router = Router::new().route("/edit", post(edit));
        let task = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
        for protocol in [Protocol::OpenaiChat, Protocol::OpenaiImages] {
            let reply = generate(
                &connection(protocol, &endpoint),
                Inputs {
                    prompt: "task".into(),
                    frames: vec![vec![1], vec![2]],
                    mask: Some(vec![3]),
                },
            )
            .await
            .unwrap();
            assert_eq!(reply.image, [1, 2, 3]);
            assert_eq!(reply.served.as_deref(), Some("served"));
        }
        task.abort();
    }

    #[test]
    fn rejects_urls_and_discards_untrusted_model_metadata() {
        let mut config = connection(Protocol::OpenaiChat, "http://127.0.0.1:1");
        let body = json!({"choices":[{"message":{"images":[{"image_url":{"url":"https://example.com/image.jpg"}}]}}]});
        assert!(extract(&config, &body).is_err());
        config.protocol = Protocol::OpenaiImages;
        assert!(extract(&config, &json!({"data":[{"url":"https://example.com"}]})).is_err());
        for model in ["mock-token", "test\nvalue", "prefix-mock-token"] {
            let result = extract(
                &config,
                &json!({"data":[{"b64_json":"AQID"}],"model":model}),
            )
            .unwrap();
            assert!(result.served.is_none());
        }
    }
}
