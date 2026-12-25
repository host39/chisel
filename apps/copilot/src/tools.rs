//! Input checks and bounded, authenticated reads. No photo bytes are needed for text tools.
use chisel_contracts::encrypted::{HomeCopy, OptionCopy};
use chisel_core::{Change, Design};
use rsauth::vault::{Envelope, Keys, Random};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::BTreeMap;
use uuid::Uuid;

const RECORD: &str = "chisel/record/v1";
const INVALID: &str = "Check the tool name, project, option and change.";
const CHANGED: &str = "Content changed or could not be opened. Check in Chisel and retry.";
const LARGE: &str = "This request is too large for the device plugin.";
const MAX_PROPOSALS: usize = 20;
const ADDRESS: &str = "Set your Chisel HTTPS origin in plugin settings, with /api if needed.";
type Result<T> = std::result::Result<T, &'static str>;

pub fn address(input: &str) -> Result<(String, String)> {
    let url: http::Uri = input.trim().parse().map_err(|_| ADDRESS)?;
    let authority = url.authority().ok_or(ADDRESS)?;
    if authority.as_str().contains('@')
        || url.query().is_some()
        || input.contains('#')
        || !matches!(url.path(), "/" | "/api" | "/api/")
        || authority.port_u16() == Some(0)
    {
        return Err(ADDRESS);
    }
    let scheme = url.scheme_str().ok_or(ADDRESS)?;
    if scheme != "https"
        && !(scheme == "http" && matches!(authority.host(), "127.0.0.1" | "localhost" | "[::1]"))
    {
        return Err(ADDRESS);
    }
    let origin = format!("{scheme}://{}", authority.as_str().to_lowercase());
    Ok((
        format!("{}{}", origin, url.path().trim_end_matches('/')),
        origin,
    ))
}

pub enum Tool {
    List,
    Inspect(Uuid),
    Edit(Uuid, Uuid, Change),
}
pub struct Answer {
    pub output: Value,
    pub write: Option<(Uuid, Value)>,
}

#[derive(Deserialize)]
pub struct Head {
    pub id: String,
    home: String,
    kind: String,
    version: i32,
    kid: String,
}
#[derive(Deserialize)]
struct Content {
    home: String,
    version: i32,
    value: Value,
}
#[derive(Deserialize)]
struct Record {
    id: String,
    version: i32,
    envelope: Envelope,
}
pub enum Opened {
    Home(String, HomeCopy),
    Option(String, Box<OptionCopy>),
}

fn id(value: &Value) -> Result<Uuid> {
    Uuid::parse_str(value.as_str().ok_or(INVALID)?).map_err(|_| INVALID)
}
impl Tool {
    pub fn parse(name: &str, mut args: Value) -> Result<Self> {
        let fields = args.as_object_mut().ok_or(INVALID)?;
        if name == "list_homes" && fields.is_empty() {
            return Ok(Self::List);
        }
        let project = id(&fields.remove("project").ok_or(INVALID)?)?;
        if name == "inspect_home" && fields.is_empty() {
            return Ok(Self::Inspect(project));
        }
        if name != "edit_room"
            || !fields.contains_key("room")
            || fields.contains_key("reference")
            || fields.contains_key("crop")
        {
            return Err(INVALID);
        }
        let option = id(&fields.remove("option").ok_or(INVALID)?)?;
        Ok(Self::Edit(
            project,
            option,
            serde_json::from_value(args).map_err(|_| INVALID)?,
        ))
    }

    pub fn select(&self, data: &Value, keys: &Keys) -> Result<Vec<Head>> {
        let mut selected = Vec::new();
        let kid = keys.kid().to_string();
        for row in data["records"].as_array().ok_or(CHANGED)? {
            let head: Head = serde_json::from_value(row.clone()).map_err(|_| CHANGED)?;
            let home = Uuid::parse_str(&head.home).map_err(|_| CHANGED)?;
            let record = Uuid::parse_str(&head.id).map_err(|_| CHANGED)?;
            let include = match self {
                Self::List => head.kind == "home",
                Self::Inspect(project) | Self::Edit(project, _, _) => {
                    home == *project && matches!(head.kind.as_str(), "home" | "option")
                }
            };
            if !include {
                continue;
            }
            if head.kid != kid || (head.kind == "home") != (home == record) || head.version < 1 {
                return Err(CHANGED);
            }
            if selected.len() >= 256 {
                return Err(LARGE);
            }
            selected.push(head);
        }
        Ok(selected)
    }

    pub fn run(
        self,
        opened: Vec<Opened>,
        keys: &Keys,
        random: &mut dyn Random,
        now: u64,
    ) -> Result<Answer> {
        let mut homes = Vec::new();
        let mut options = Vec::new();
        let mut pending = 0;
        for item in opened {
            match item {
                Opened::Home(id, home) => homes.push((id, home)),
                Opened::Option(id, option) if !option.pending => options.push((id, option)),
                Opened::Option(..) => pending += 1,
            }
        }
        let output = match self {
            Self::List => {
                json!({"homes":homes.iter().map(|(id,home)|json!({"id":id,"name":home.name,"archived":home.archived})).collect::<Vec<_>>()})
            }
            Self::Inspect(_) if homes.len() == 1 => {
                json!({"notes":homes[0].1.context,"options":options.iter().map(|(id,option)|json!({"id":id,"parent":option.parent,"summary":option.summary,"kept":option.kept,"layout":option.design.layout,"changes":option.design.changes,"review":option.design.review})).collect::<Vec<_>>()})
            }
            Self::Edit(home, parent, change) if homes.len() == 1 => {
                if pending >= MAX_PROPOSALS {
                    return Err("Review a pending proposal in Chisel first.");
                }
                let parent_id = parent.to_string();
                let (_, saved) = options
                    .into_iter()
                    .find(|(id, _)| id == &parent_id)
                    .ok_or(INVALID)?;
                let proposal = proposal(parent, *saved, change, now)?;
                return seal(home, proposal, keys, random);
            }
            _ => return Err(INVALID),
        };
        if output.to_string().len() > 256 * 1024 {
            return Err(LARGE);
        }
        Ok(Answer {
            output,
            write: None,
        })
    }
}

pub fn open(keys: &Keys, batch: &[Head], items: &Value, bytes: &mut usize) -> Result<Vec<Opened>> {
    let rows: Vec<Record> = serde_json::from_value(items.clone()).map_err(|_| CHANGED)?;
    if rows.len() != batch.len() {
        return Err(CHANGED);
    }
    let mut records = rows
        .into_iter()
        .map(|r| (r.id.clone(), r))
        .collect::<BTreeMap<_, _>>();
    batch
        .iter()
        .map(|head| {
            let row = records.remove(&head.id).ok_or(CHANGED)?;
            *bytes += row.envelope.sealed.len();
            if *bytes > 8 * 1024 * 1024 {
                return Err(LARGE);
            }
            let data: Content = keys
                .open_value(RECORD, &head.kind, &head.id, &row.envelope)
                .map_err(|_| CHANGED)?;
            if data.home != head.home || data.version != head.version || row.version != head.version
            {
                return Err(CHANGED);
            }
            match head.kind.as_str() {
                "home" => Ok(Opened::Home(
                    head.id.clone(),
                    serde_json::from_value(data.value).map_err(|_| CHANGED)?,
                )),
                "option" => Ok(Opened::Option(
                    head.id.clone(),
                    serde_json::from_value(data.value).map_err(|_| CHANGED)?,
                )),
                _ => Err(CHANGED),
            }
        })
        .collect()
}

fn proposal(parent: Uuid, option: OptionCopy, change: Change, now: u64) -> Result<OptionCopy> {
    let design: Design = serde_json::to_value(option.design)
        .and_then(serde_json::from_value)
        .map_err(|_| CHANGED)?;
    design.validate().map_err(|_| CHANGED)?;
    design
        .require_reviewed()
        .map_err(|_| "Finish reviewing the plan in Chisel first.")?;
    let room = design.layout.rooms.get(change.room).ok_or(INVALID)?;
    let summary = change.summary(&room.name);
    let design = serde_json::to_value(design.edited(change).map_err(|_| INVALID)?)
        .and_then(serde_json::from_value)
        .map_err(|_| INVALID)?;
    let created = jiff::Timestamp::from_millisecond(now.try_into().map_err(|_| INVALID)?)
        .map_err(|_| INVALID)?
        .to_string();
    Ok(OptionCopy {
        parent: Some(parent.to_string()),
        author: "assistant".into(),
        summary,
        request: None,
        created,
        pending: true,
        kept: false,
        design,
    })
}

fn seal(home: Uuid, proposal: OptionCopy, keys: &Keys, random: &mut dyn Random) -> Result<Answer> {
    let mut bytes = [0; 16];
    random.fill(&mut bytes);
    let id = uuid::Builder::from_random_bytes(bytes).into_uuid();
    let content = json!({"home":home.to_string(),"version":1,"value":proposal});
    let envelope = keys
        .seal_value(random, RECORD, "option", &id.to_string(), &content)
        .map_err(|_| CHANGED)?;
    let body = json!({"home":home.to_string(),"kind":"option","version":0,"envelope":envelope,"file":null});
    Ok(Answer {
        output: json!({"id":id.to_string(),"pending":true,"summary":proposal.summary}),
        write: Some((id, body)),
    })
}
