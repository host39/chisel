//! Operator configuration. Only the recipient projection crosses the API boundary.
use std::fmt;
use std::io::Read;

use chisel_contracts::{AiCapabilities, Recipient};
use chisel_database::Env;
use serde::Deserialize;
use url::{Host, Url};

#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    #[error("api.ai.unreadable CHISEL_AI_CONFIG")]
    Unreadable,
    #[error("api.ai.invalid-json CHISEL_AI_CONFIG line {0}, column {1}")]
    InvalidJson(usize, usize),
    #[error("api.ai.invalid-setting {0}.{1}")]
    InvalidSetting(&'static str, &'static str),
}

#[derive(Clone, Copy, Deserialize, Eq, PartialEq)]
#[serde(rename_all = "kebab-case")]
pub enum Protocol {
    OpenaiChat,
    AnthropicMessages,
    OpenaiImages,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Role {
    provider: String,
    model: String,
    protocol: Protocol,
    endpoint: String,
    api_key_env: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct FileConfig {
    chat: Option<Role>,
    vision: Option<Role>,
    image: Option<Role>,
}

#[derive(Clone, Eq, PartialEq)]
pub struct Connection {
    pub recipient: Recipient,
    pub protocol: Protocol,
    pub endpoint: Url,
    pub api_key: Option<String>,
}

#[derive(Clone, Default, Eq, PartialEq)]
pub struct Connections {
    pub chat: Option<Connection>,
    pub vision: Option<Connection>,
    pub image: Option<Connection>,
}

impl fmt::Debug for Connections {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("Connections([redacted])")
    }
}

fn valid_endpoint(url: &Url) -> bool {
    let local = match url.host() {
        Some(Host::Domain("localhost")) => true,
        Some(Host::Ipv4(ip)) => ip.is_loopback(),
        Some(Host::Ipv6(ip)) => ip.is_loopback(),
        _ => false,
    };
    (url.scheme() == "https" || (local && url.scheme() == "http"))
        && url.has_host()
        && url.username().is_empty()
        && url.password().is_none()
        && url.fragment().is_none()
        && url.query().is_none()
}

impl Role {
    fn resolve(self, role: &'static str, env: &Env) -> Result<Connection, ConfigError> {
        let invalid = |field| ConfigError::InvalidSetting(role, field);
        for (field, label) in [("provider", &self.provider), ("model", &self.model)] {
            if label.trim().is_empty() || label.len() > 200 || label.chars().any(char::is_control) {
                return Err(invalid(field));
            }
        }
        let supported = match self.protocol {
            Protocol::OpenaiChat => true,
            Protocol::AnthropicMessages => role != "image",
            Protocol::OpenaiImages => role == "image",
        };
        if !supported {
            return Err(invalid("protocol"));
        }
        let endpoint = Url::parse(&self.endpoint).map_err(|_| invalid("endpoint"))?;
        if !valid_endpoint(&endpoint) {
            return Err(invalid("endpoint"));
        }
        let api_key = self
            .api_key_env
            .map(|name| {
                env.get(&name)
                    .filter(|value| !value.chars().any(char::is_control))
                    .map(str::to_owned)
                    .ok_or_else(|| invalid("apiKeyEnv"))
            })
            .transpose()?;
        Ok(Connection {
            recipient: Recipient {
                provider: self.provider,
                model: self.model,
            },
            protocol: self.protocol,
            endpoint,
            api_key,
        })
    }
}

impl Connections {
    pub fn load(env: &Env) -> Result<Self, ConfigError> {
        let Some(path) = env.get("CHISEL_AI_CONFIG") else {
            return Ok(Self::default());
        };
        let file = std::fs::File::open(path).map_err(|_| ConfigError::Unreadable)?;
        let mut bytes = Vec::new();
        file.take(65537)
            .read_to_end(&mut bytes)
            .map_err(|_| ConfigError::Unreadable)?;
        if bytes.len() > 65536 {
            return Err(ConfigError::InvalidSetting("file", "max-64KiB"));
        }
        Self::parse(&bytes, env)
    }

    pub fn parse(bytes: &[u8], env: &Env) -> Result<Self, ConfigError> {
        // Serde also accepts positional arrays for structs. Check the object shape,
        // then decode the original bytes so duplicate fields still fail.
        let invalid =
            |error: serde_json::Error| ConfigError::InvalidJson(error.line(), error.column());
        let roles: serde_json::Map<String, serde_json::Value> =
            serde_json::from_slice(bytes).map_err(invalid)?;
        if roles.values().any(|entry| !entry.is_object()) {
            return Err(ConfigError::InvalidSetting("file", "role-object"));
        }
        let file: FileConfig = serde_json::from_slice(bytes).map_err(invalid)?;
        Ok(Self {
            chat: file
                .chat
                .map(|entry| entry.resolve("chat", env))
                .transpose()?,
            vision: file
                .vision
                .map(|entry| entry.resolve("vision", env))
                .transpose()?,
            image: file
                .image
                .map(|entry| entry.resolve("image", env))
                .transpose()?,
        })
    }

    pub fn capabilities(&self) -> AiCapabilities {
        let recipient = |role: &Connection| role.recipient.clone();
        AiCapabilities {
            chat: self.chat.as_ref().map(recipient),
            vision: self.vision.as_ref().map(recipient),
            image: self.image.as_ref().map(recipient),
        }
    }
}

#[cfg(test)]
mod tests {
    use chisel_database::Env;
    use serde_json::json;

    use crate::config::ai::Connections;

    #[test]
    fn missing_file_and_empty_configuration_are_distinct() {
        assert_eq!(
            Connections::load(&Env::default()).unwrap(),
            Connections::default()
        );
        assert_eq!(
            Connections::parse(b"{}", &Env::default()).unwrap(),
            Connections::default()
        );
        assert!(
            Connections::load(&Env::from([(
                "CHISEL_AI_CONFIG",
                "/nonexistent/chisel.json"
            )]))
            .is_err()
        );
    }

    #[test]
    fn rejects_positional_and_duplicate_configuration() {
        for input in [
            r#"[null,null,null]"#,
            r#"{"vision":["Example","model","openai-chat","https://example.org",null]}"#,
            r#"{"image":null}"#,
            r#"{"chat":{},"chat":{}}"#,
        ] {
            assert!(Connections::parse(input.as_bytes(), &Env::default()).is_err());
        }
    }

    #[test]
    fn validates_roles_without_echoing_input() {
        let mut input = json!({"image":{"provider":"Lab","model":"photo","endpoint":"http://127.0.0.1:8000/v1/images/edits","protocol":"openai-images"}});
        let parse = |value: &serde_json::Value| {
            Connections::parse(value.to_string().as_bytes(), &Env::default())
        };
        assert!(parse(&input).unwrap().image.is_some());
        for (field, value) in [
            ("endpoint", "http://example.org"),
            ("endpoint", "https://secret@example.org"),
            ("endpoint", "https://example.org?token=secret"),
            ("provider", " "),
            ("protocol", "anthropic-messages"),
            ("apiKeyEnv", "MISSING"),
            ("apiKey", "secret"),
            ("model", ""),
        ] {
            let original = input.clone();
            input["image"][field] = json!(value);
            let error = parse(&input).unwrap_err();
            assert!(!error.to_string().contains("secret"));
            input = original;
        }
    }
}
