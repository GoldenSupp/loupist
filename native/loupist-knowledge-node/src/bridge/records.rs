use super::{encode, Identity, Role, Store};
use loupist_knowledge::{Original, VerifiedOriginal};
use loupist_knowledge_boundary::Failure;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicI32, Ordering};

// Private host calls only. Original is an attestation by the desktop, never a tool request.
#[derive(Deserialize)]
#[serde(
    tag = "action",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub(super) enum Request {
    Asset {
        asset_id: String,
    },
    Candidates {
        term: String,
        at_us: i64,
        after: Option<String>,
    },
    Aliases {
        asset_id: String,
        offset: u32,
    },
    Reviews {
        first: String,
        second: String,
        offset: u32,
    },
    Observation {
        stream: String,
        effective_us: i64,
        known_at_us: i64,
    },
    History {
        stream: String,
        known_at_us: i64,
        offset: u32,
    },
    Register {
        asset_id: String,
        original: Original,
    },
    Create {
        request_id: String,
        original: Original,
    },
    Alias {
        request_id: String,
        original: Original,
    },
    Review {
        expected: i64,
        original: Original,
    },
    Record {
        stream: String,
        expected: i64,
        original: Original,
    },
}

fn page<T: Serialize>(rows: Vec<T>, offset: u32) -> Result<Value, Failure> {
    let start = offset as usize;
    let end = rows.len().min(start + 16);
    let items = rows.get(start..end).ok_or(Failure::Invalid)?;
    encode(json!({"items":items,"next":(end<rows.len()).then_some(end)}))
}

impl Request {
    pub(super) fn run(
        self,
        store: &mut Store,
        identity: Identity,
        revoked: &AtomicI32,
    ) -> Result<Value, Failure> {
        if identity.actor != Role::User
            || identity.epoch.trim().is_empty()
            || identity.principal.workspace_id.trim().is_empty()
            || revoked.load(Ordering::SeqCst) != 0
        {
            return Err(Failure::Denied);
        }
        let c = &identity.context();
        match self {
            Self::Asset { asset_id } => encode(store.asset_subject(c, &asset_id)?),
            Self::Candidates { term, at_us, after } => {
                let mut ids = store
                    .local_asset_candidates(c, &term, at_us)?
                    .into_iter()
                    .filter(|item| after.as_ref().is_none_or(|a| item.asset_id() > a.as_str()))
                    .map(|item| item.asset_id().to_owned());
                let items: Vec<_> = ids.by_ref().take(32).collect();
                let next = ids.next().and(items.last());
                Ok(json!({"items":items,"next":next}))
            }
            Self::Aliases { asset_id, offset } => page(store.asset_aliases(c, &asset_id)?, offset),
            Self::Reviews {
                first,
                second,
                offset,
            } => page(store.identity_history(c, &first, &second)?, offset),
            Self::Observation {
                stream,
                effective_us,
                known_at_us,
            } => encode(store.observation_as_of(c, &stream, effective_us, known_at_us)?),
            Self::History {
                stream,
                known_at_us,
                offset,
            } => page(store.observation_history(c, &stream, known_at_us)?, offset),
            Self::Register { asset_id, original } => {
                encode(store.register_asset(c, &asset_id, &VerifiedOriginal(original))?)
            }
            Self::Create {
                request_id,
                original,
            } => encode(store.create_local_asset(c, &request_id, &VerifiedOriginal(original))?),
            Self::Alias {
                request_id,
                original,
            } => encode(store.add_asset_alias(c, &request_id, &VerifiedOriginal(original))?),
            Self::Review { expected, original } => {
                encode(store.review_identity(c, expected, &VerifiedOriginal(original))?)
            }
            Self::Record {
                stream,
                expected,
                original,
            } => encode(store.record_observation(
                c,
                &stream,
                expected,
                &VerifiedOriginal(original),
            )?),
        }
    }
}
