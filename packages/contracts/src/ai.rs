use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct Recipient {
    #[serde(with = "label")]
    #[cfg_attr(test, ts(as = "String"))]
    pub provider: String,
    #[serde(with = "label")]
    #[cfg_attr(test, ts(as = "String"))]
    pub model: String,
}

impl Recipient {
    pub fn valid_label(label: &str) -> bool {
        label.len() <= 200
            && label.chars().any(|c| !c.is_whitespace() && c != '\u{feff}')
            && !label.chars().any(char::is_control)
    }
}

// Keep configured names intact on the wire and enforce the same rule in both directions.
pub(crate) mod label {
    use crate::Recipient;
    use serde::{Deserialize, Deserializer, Serializer};

    pub fn deserialize<'de, D: Deserializer<'de>>(input: D) -> Result<String, D::Error> {
        let label = String::deserialize(input)?;
        if Recipient::valid_label(&label) {
            Ok(label)
        } else {
            Err(serde::de::Error::custom("Invalid provider or model name"))
        }
    }

    pub fn serialize<S: Serializer>(label: &str, output: S) -> Result<S::Ok, S::Error> {
        if !Recipient::valid_label(label) {
            return Err(serde::ser::Error::custom("Invalid provider or model name"));
        }
        output.serialize_str(label)
    }
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize, ToSchema)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct AiCapabilities {
    pub chat: Option<Recipient>,
    pub vision: Option<Recipient>,
    pub image: Option<Recipient>,
}
