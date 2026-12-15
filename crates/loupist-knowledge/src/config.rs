use crate::{id, Error, Pin, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;

const MAX_SAFE_INTEGER: u64 = (1 << 53) - 1;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FieldKind {
    Text,
    Integer,
    Boolean,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Field {
    pub id: String,
    pub label: String,
    pub kind: FieldKind,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct View {
    pub kind: String,
    pub field_id: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Definition {
    pub version: u32,
    pub fields: Vec<Field>,
    pub view: Option<View>,
    #[serde(default)]
    pub operations: Vec<String>,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayValue<'a> {
    pub field_id: &'a str,
    pub label: &'a str,
    pub value: Value,
}

impl Definition {
    fn validate(&self) -> Result<()> {
        if self.version != 1 || !self.operations.is_empty() {
            return Err(Error::Unsupported);
        }
        if !(1..=64).contains(&self.fields.len()) {
            return Err(Error::Invalid);
        }
        let mut ids = HashSet::new();
        for field in &self.fields {
            id(&field.id)?;
            if !ids.insert(&field.id)
                || field.label.trim().is_empty()
                || field.label.len() > 256
                || field.label.chars().any(char::is_control)
            {
                return Err(Error::Invalid);
            }
        }
        if let Some(view) = &self.view {
            if view.kind != "field" {
                return Err(Error::Unsupported);
            }
            if !ids.contains(&view.field_id) {
                return Err(Error::Invalid);
            }
        }
        Ok(())
    }

    /// Validate and label the explicitly selected field without coercion or inference.
    pub fn display(&self, value: Value) -> Result<DisplayValue<'_>> {
        self.validate()?;
        let view = self.view.as_ref().ok_or(Error::Unsupported)?;
        let field = self
            .fields
            .iter()
            .find(|f| f.id == view.field_id)
            .ok_or(Error::Invalid)?;
        let valid = match field.kind {
            FieldKind::Boolean => value.is_boolean(),
            FieldKind::Integer => value
                .as_i64()
                .is_some_and(|n| n.unsigned_abs() <= MAX_SAFE_INTEGER),
            FieldKind::Text => value.as_str().is_some_and(|s| s.len() <= 8192),
        };
        if !valid {
            return Err(Error::Invalid);
        }
        Ok(DisplayValue {
            field_id: &field.id,
            label: &field.label,
            value,
        })
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Settings {
    Blank,
    Off,
    Fields(Definition),
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Document {
    pub settings: Settings,
    #[serde(default)]
    pub pins: Vec<Pin>,
}

impl Document {
    pub(crate) fn validate(&self) -> Result<()> {
        match &self.settings {
            Settings::Fields(definition) => definition.validate(),
            _ if !self.pins.is_empty() => Err(Error::Invalid),
            _ => Ok(()),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum State {
    Available(Document),
    Restricted,
    Unsupported,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Config {
    pub revision: i64,
    pub state: State,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Proposal {
    Edit(Document),
    Rollback { revision: i64 },
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DraftPut {
    pub version: u32,
    pub request_id: String,
    pub draft_id: String,
    pub expected_revision: i64,
    pub base: i64,
    pub intent: String,
    #[serde(default)]
    pub questions: Vec<String>,
    pub proposal: Proposal,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Draft {
    pub draft_id: String,
    pub revision: i64,
    pub base: i64,
    pub epoch: i64,
    pub intent: String,
    pub questions: Vec<String>,
    pub document: Document,
    pub rollback_from: Option<i64>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preview {
    pub draft: Draft,
    pub before: Config,
    pub preview_hash: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Apply {
    pub version: u32,
    pub request_id: String,
    pub draft_id: String,
    pub base: i64,
    pub preview_hash: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Operation {
    Draft,
    Apply,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Receipt {
    pub request_id: String,
    pub operation: Operation,
    pub digest: String,
    pub draft_id: String,
    pub draft_revision: i64,
    pub revision: i64,
}
