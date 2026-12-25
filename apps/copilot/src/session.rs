//! An RSAuth login and vault check precede any home request. Only the device secret store
//! receives a bearer or an exported data key. Tool replies never include an upstream error.
use crate::device::{EXPIRED, Entropy, INVALID, Result, Server, VAULT_MISSING, save, secret, take};
use copilot_plugin::{read, write};
use rsauth::{
    base64url::{decode, encode},
    bind_to_server,
    opaque::Login,
    vault::{
        DeviceKey, Header, Keys, Memory, RecoveryKey, Secret, SlotKind, Standing, VaultError,
        standing, unlock,
    },
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use zeroize::{Zeroize, Zeroizing};

const LOCKED: &str = "In plugin settings enter your sign-in password again or supply the encryption passphrase or recovery key. Never send secrets in chat.";
const HISTORY: &str = "Could not read the device’s account history.";

#[derive(Serialize, Deserialize)]
struct Profile {
    place: String,
    account: String,
    token: String,
    keys: Option<String>,
    device: Option<String>,
}
impl Profile {
    async fn forget_key(&mut self) -> Result<()> {
        if self.keys.is_some() {
            self.keys.zeroize();
            persist(self).await?;
        }
        Ok(())
    }
}

impl Drop for Profile {
    fn drop(&mut self) {
        self.token.zeroize();
        self.keys.zeroize();
        self.device.zeroize();
    }
}
fn text(value: &Value) -> Result<&str> {
    value.as_str().filter(|s| !s.is_empty()).ok_or(INVALID)
}

async fn login(
    server: &Server,
    username: &str,
    password: &str,
    device: Option<&str>,
) -> Result<(Profile, Zeroizing<Vec<u8>>)> {
    let (login, first) = Login::start(password).map_err(|_| EXPIRED)?;
    let start = server
        .request(
            "POST",
            "/auth/opaque/login/start",
            None,
            Some(json!({
                "username":username,"credentialRequest":encode(&first),"device":device
            })),
        )
        .await?;
    let data = &start["data"];
    let answer = decode(text(&data["credentialResponse"])?).ok_or(INVALID)?;
    let signed = login.finish(password, &answer).map_err(|_| EXPIRED)?;
    let finish = server
        .request(
            "POST",
            "/auth/opaque/login/finish",
            None,
            Some(json!({
                "login":text(&data["login"])?,
                "credentialFinalization":encode(&signed.finalization),
                "serverProof":bind_to_server(&server.origin,&encode(&signed.session_key))
            })),
        )
        .await?;
    let data = &finish["data"];
    if data["user"]["pending"] != false {
        return Err(EXPIRED);
    }
    Ok((
        Profile {
            place: Memory::place(&server.base, username),
            account: text(&data["user"]["id"])?.into(),
            token: text(&data["token"])?.into(),
            keys: None,
            device: data["device"].as_str().or(device).map(String::from),
        },
        signed.export_key,
    ))
}

fn local(
    header: &Header,
    memory: &Memory,
    export: Option<&[u8]>,
    typed: Option<&str>,
) -> Result<Keys> {
    if let (Some(slot), Some(value)) = (header.password(), export)
        && let Ok(keys) = unlock(header, &slot.id, &Secret::Password(value), memory.seen())
    {
        return Ok(keys);
    }
    let value = typed.ok_or(LOCKED)?;
    let recovery = RecoveryKey::parse(value).ok();
    for slot in &header.slots {
        let secret = match slot.kind {
            SlotKind::Passphrase => Secret::Passphrase(value),
            SlotKind::RecoveryKey if recovery.is_some() => {
                Secret::RecoveryKey(recovery.as_ref().ok_or(LOCKED)?)
            }
            _ => continue,
        };
        if let Ok(keys) = unlock(header, &slot.id, &secret, memory.seen()) {
            return Ok(keys);
        }
    }
    Err(LOCKED)
}

async fn check(
    server: &Server,
    profile: &mut Profile,
    memory: &mut Memory,
    export: Option<&[u8]>,
    typed: Option<&str>,
) -> Result<Keys> {
    let mut reply = match server
        .request("GET", "/auth/vault", Some(&profile.token), None)
        .await
    {
        Ok(reply) => reply,
        Err(VAULT_MISSING) => {
            profile.forget_key().await?;
            return Err(VAULT_MISSING);
        }
        Err(error) => return Err(error),
    };
    let header: Header = serde_json::from_value(reply["data"].take()).map_err(|_| INVALID)?;
    let mut reply = server
        .request("GET", "/auth/vault/retired", Some(&profile.token), None)
        .await?;
    let retired: Vec<_> = serde_json::from_value(reply["items"].take()).map_err(|_| INVALID)?;
    let mut held = profile
        .keys
        .as_deref()
        .map(Keys::import)
        .transpose()
        .map_err(|_| INVALID)?;
    let status = standing(held.as_ref(), memory, Some(&header), &retired);
    if matches!(status, Err(VaultError::StartedOver))
        || matches!(status, Ok(Standing::AskServer | Standing::Locked)) && held.is_some()
    {
        held = None;
        profile.forget_key().await?;
    }
    let keys = match status.map_err(|_| INVALID)? {
        Standing::Ready(_) => held.ok_or(INVALID)?,
        Standing::AskServer => {
            let device = DeviceKey::generate(&mut Entropy);
            let answer = server
                .request(
                    "POST",
                    "/auth/vault/open",
                    Some(&profile.token),
                    Some(json!({"deviceKey":device.public()})),
                )
                .await?;
            let data = &answer["data"];
            if text(&data["kid"])? != header.kid {
                return Err(INVALID);
            }
            device
                .open(memory, &header, &profile.account, text(&data["sealed"])?)
                .map_err(|_| INVALID)?
        }
        Standing::Locked => local(&header, memory, export, typed)?,
        Standing::Create => return Err(INVALID),
    };
    let Standing::Ready(verified) =
        standing(Some(&keys), memory, Some(&header), &retired).map_err(|_| INVALID)?
    else {
        return Err(INVALID);
    };
    *memory = verified;
    Ok(keys)
}

pub async fn connect(server: &Server) -> Result<(Zeroizing<String>, Keys)> {
    let username = secret("username").await?.ok_or(EXPIRED)?;
    let username = username.trim();
    let place = Memory::place(&server.base, username);
    let mut memory: Memory = read(&place)
        .await
        .map_err(|_| HISTORY)?
        .map(|s| serde_json::from_str(&s))
        .transpose()
        .map_err(|_| HISTORY)?
        .unwrap_or_default();
    let prior = secret("session")
        .await?
        .map(|s| serde_json::from_str::<Profile>(&s))
        .transpose()
        .map_err(|_| INVALID)?
        .filter(|s| s.place == place);
    let password = take("password").await?;
    let typed = take("passphrase").await?;
    let (mut profile, export) = if let Some(password) = password {
        let (new, key) = login(
            server,
            username,
            &password,
            prior.as_ref().and_then(|p| p.device.as_deref()),
        )
        .await?;
        if let Some(old) = prior {
            let _ = server
                .request("POST", "/auth/logout", Some(&old.token), None)
                .await;
        }
        persist(&new).await?;
        (new, Some(key))
    } else {
        (prior.ok_or(EXPIRED)?, None)
    };
    let keys = check(
        server,
        &mut profile,
        &mut memory,
        export.as_ref().map(|s| s.as_slice()),
        typed.as_ref().map(|s| s.as_str()),
    )
    .await?;
    write(
        &place,
        Some(&serde_json::to_string(&memory).map_err(|_| HISTORY)?),
    )
    .await
    .map_err(|_| HISTORY)?;
    profile.keys.zeroize();
    profile.keys = Some(keys.export().to_string());
    persist(&profile).await?;
    Ok((Zeroizing::new(std::mem::take(&mut profile.token)), keys))
}

async fn persist(profile: &Profile) -> Result<()> {
    let encoded = Zeroizing::new(serde_json::to_string(profile).map_err(|_| INVALID)?);
    save("session", Some(&encoded)).await
}
