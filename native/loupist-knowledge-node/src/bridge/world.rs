use super::{Identity, Store};
use loupist_knowledge::{
    world::{
        Change, Evidence, Node, Projection, Publication, Query, Reference, Relation, Version, World,
    },
    Context, ObjectRef, Pin, Selection,
};
use loupist_knowledge_boundary::Failure;
use serde::{de::Error, Deserialize, Deserializer};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::str::FromStr;
use std::sync::atomic::{AtomicI32, Ordering};

#[cfg(test)]
mod tests;

const MAX_SELECTED: usize = 1024 * 1024;

type Result<T> = std::result::Result<T, Failure>;

pub(super) fn decimal<'de, D: Deserializer<'de>, T: FromStr>(
    d: D,
) -> std::result::Result<T, D::Error> {
    let digits = String::deserialize(d)?;
    if digits.starts_with('0') || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return Err(D::Error::custom("invalid revision"));
    }
    digits
        .parse()
        .map_err(|_| D::Error::custom("invalid revision"))
}

#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Head {
    identity: Identity,
    #[serde(deserialize_with = "decimal")]
    scope_epoch: i64,
    #[serde(deserialize_with = "decimal")]
    config_revision: i64,
    #[serde(deserialize_with = "decimal")]
    publication: u64,
    #[serde(deserialize_with = "decimal")]
    authority: u64,
}

impl Head {
    fn version(&self) -> Version {
        Version {
            config_revision: self.config_revision,
            publication: self.publication,
            authority: self.authority,
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Key {
    id: String,
    #[serde(deserialize_with = "decimal")]
    revision: u64,
}

impl From<Key> for Reference {
    fn from(key: Key) -> Self {
        Self {
            id: key.id,
            revision: key.revision,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Passage {
    object: ObjectRef,
    route_id: String,
    binding: String,
    #[serde(deserialize_with = "decimal")]
    grant_epoch: i64,
    digest: String,
    selection: Selection,
    selected_digest: String,
}

#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum Source {
    Passage {
        pin: Box<Passage>,
    },
    Asset {
        asset_id: String,
    },
    Observation {
        stream: String,
        #[serde(deserialize_with = "decimal")]
        revision: i64,
    },
}

impl From<Passage> for Pin {
    fn from(pin: Passage) -> Self {
        Self {
            object: pin.object,
            route_id: pin.route_id,
            binding: pin.binding,
            grant_epoch: pin.grant_epoch,
            digest: pin.digest,
            selection: pin.selection,
            selected_digest: pin.selected_digest,
        }
    }
}

impl From<Source> for Evidence {
    fn from(source: Source) -> Self {
        match source {
            Source::Passage { pin } => Self::Passage((*pin).into()),
            Source::Asset { asset_id } => Self::Asset(asset_id),
            Source::Observation { stream, revision } => Self::Observation { stream, revision },
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Fact {
    label: String,
    citations: Vec<Key>,
}

impl From<Fact> for Node {
    fn from(fact: Fact) -> Self {
        Self {
            label: fact.label,
            citations: keys(fact.citations),
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Link {
    from: Key,
    to: Key,
    label: String,
    citations: Vec<Key>,
}

impl From<Link> for Relation {
    fn from(link: Link) -> Self {
        Self {
            from: link.from.into(),
            to: link.to.into(),
            label: link.label,
            citations: keys(link.citations),
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, bound(deserialize = "T: Deserialize<'de>"))]
struct Record<T> {
    key: Key,
    // Only explicit null is a tombstone.
    #[serde(deserialize_with = "Option::deserialize")]
    value: Option<T>,
}

fn changes<T, U: From<T>>(records: Vec<Record<T>>) -> Vec<Change<U>> {
    records
        .into_iter()
        .map(|record| Change {
            key: record.key.into(),
            value: record.value.map(U::from),
        })
        .collect()
}

fn keys(values: Vec<Key>) -> Vec<Reference> {
    values.into_iter().map(Reference::from).collect()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {
    head: Head,
    citations: Vec<Record<Source>>,
    nodes: Vec<Record<Fact>>,
    edges: Vec<Record<Link>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Search {
    seeds: Vec<Key>,
    hops: usize,
    max_nodes: usize,
    max_edges: usize,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Request {
    version: u32,
    current: Head,
    enrolled: bool,
    can_read: bool,
    can_resolve: bool,
    input: Input,
    query: Search,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Page {
    slot: String,
    index: usize,
    last: bool,
    request: Request,
}

impl Page {
    pub(super) fn push(
        mut self,
        slot: &mut Option<Page>,
        store: &mut Store,
        revoked: &AtomicI32,
    ) -> Result<Value> {
        let prior = slot.take();
        let page = &mut self.request;
        if self.slot.len() != 36
            || self.index >= 256
            || page.version != 1
            || page.current != page.input.head
            || !page.enrolled
            || !page.can_read
            || !page.can_resolve
            || revoked.load(Ordering::SeqCst) != 0
            || [
                page.input.nodes.len(),
                page.input.edges.len(),
                page.input.citations.len(),
                page.query.seeds.len(),
            ]
            .into_iter()
            .any(|n| n > 32)
        {
            return Err(Failure::Denied);
        }
        if self.index > 0 {
            let mut before = prior
                .filter(|p| {
                    p.slot == self.slot
                        && p.index + 1 == self.index
                        && p.request.current == page.current
                })
                .ok_or(Failure::Invalid)?
                .request;
            before.input.nodes.append(&mut page.input.nodes);
            before.input.edges.append(&mut page.input.edges);
            before.input.citations.append(&mut page.input.citations);
            before.query.seeds.append(&mut page.query.seeds);
            self.request = before;
        }
        if self.last {
            return self.request.run(store, revoked);
        }
        let next = self.index + 1;
        *slot = Some(self);
        Ok(json!(next))
    }
}

impl Request {
    pub(super) fn run(self, store: &mut Store, revoked: &AtomicI32) -> Result<Value> {
        if self.version != 1 {
            return Err(Failure::Unsupported);
        }
        let current = self.current;
        let input = self.input;
        if !self.enrolled
            || !self.can_read
            || !self.can_resolve
            || current != input.head
            || current.identity.principal.workspace_id.trim().is_empty()
            || current.identity.epoch.trim().is_empty()
            || revoked.load(Ordering::SeqCst) != 0
        {
            return Err(Failure::Denied);
        }

        let publication = Publication {
            context: input.head.identity.context(),
            version: input.head.version(),
            citations: changes(input.citations),
            nodes: changes(input.nodes),
            edges: changes(input.edges),
        };
        let seeds = keys(self.query.seeds);
        let query = Query {
            seeds: &seeds,
            hops: self.query.hops,
            max_nodes: self.query.max_nodes,
            max_edges: self.query.max_edges,
        };
        // Only the exact immutable Context authenticated above may use this live lease.
        let live = |ctx: &Context, version: Version| {
            std::ptr::eq(ctx, &publication.context)
                && version == current.version()
                && revoked.load(Ordering::SeqCst) == 0
        };
        project(store, &publication, &query, current.scope_epoch, live)
    }
}

fn checked_read(
    world: &mut World<'_>,
    query: &Query<'_>,
    epoch: i64,
    live: impl Fn(&Context, Version) -> bool,
) -> Result<Projection> {
    let view = world.read(query, live)?;
    if view.schema != 1 || view.epoch != epoch {
        return Err(Failure::Denied);
    }
    if view.citations.len() > 128 {
        return Err(Failure::Unavailable);
    }
    Ok(view)
}

fn project(
    store: &mut Store,
    input: &Publication,
    query: &Query<'_>,
    epoch: i64,
    live: impl Fn(&Context, Version) -> bool,
) -> Result<Value> {
    let mut pins = BTreeMap::new();
    let mut typed = BTreeMap::new();
    let mut originals = BTreeMap::new();
    for record in &input.citations {
        match &record.value {
            None => (),
            Some(Evidence::Passage(pin)) => {
                pins.insert(record.key.clone(), pin.clone());
            }
            Some(source) => {
                typed.insert(&record.key, source);
            }
        }
    }

    // World keeps its pins private. Read only reachable typed originals, then rebuild on the same Store.
    let preliminary = if typed.is_empty() {
        None
    } else {
        let view = {
            let mut world = World::build(store, input, &live)?;
            checked_read(&mut world, query, epoch, &live)?
        };
        let mut bytes = 0;
        for key in &view.citations {
            if !live(&input.context, input.version) {
                return Err(Failure::Denied);
            }
            let Some(source) = typed.get(key) else {
                continue;
            };
            let pin = match source {
                Evidence::Asset(id) => store.asset(&input.context, id)?.original.pin,
                Evidence::Observation { stream, revision } => {
                    store
                        .observation_history(&input.context, stream, i64::MAX)?
                        .pop()
                        .filter(|head| head.revision == *revision)
                        .ok_or(Failure::Unavailable)?
                        .original
                        .pin
                }
                Evidence::Passage(_) => return Err(Failure::Invalid),
            };
            let selected = store.resolve(&input.context, &pin)?;
            bytes += selected.len();
            if bytes > MAX_SELECTED {
                return Err(Failure::Unavailable);
            }
            originals.insert(key.clone(), selected);
            pins.insert(key.clone(), pin);
        }
        Some(view)
    };

    let mut world = World::build(store, input, &live)?;
    let view = checked_read(&mut world, query, epoch, &live)?;
    if preliminary.is_some_and(|before| {
        before.nodes != view.nodes
            || before.edges != view.edges
            || before.citations != view.citations
            || before.truncated != view.truncated
    }) {
        return Err(Failure::Stale);
    }
    let mut citations = Vec::new();
    let mut bytes = 0;
    for key in &view.citations {
        let pin = pins.get(key).ok_or(Failure::Unavailable)?;
        let selected = world.resolve(query, key, &live)?;
        if originals
            .get(key)
            .is_some_and(|original| original != &selected)
        {
            return Err(Failure::Stale);
        }
        bytes += selected.len();
        if bytes > MAX_SELECTED {
            return Err(Failure::Unavailable);
        }
        citations.push(json!({
            "key": reference(key),
            "pin": {
                "object": pin.object, "routeId": pin.route_id, "digest": pin.digest,
                "selection": pin.selection, "selectedDigest": pin.selected_digest,
            },
            "selected": selected,
        }));
    }
    let output = response(view, citations);
    // Fence any commit or cancellation during output assembly as well.
    checked_read(&mut world, query, epoch, &live)?;
    Ok(output)
}

fn reference(key: &Reference) -> Value {
    json!({"id": key.id, "revision": key.revision.to_string()})
}

fn references(keys: &[Reference]) -> Vec<Value> {
    keys.iter().map(reference).collect()
}

fn response(view: Projection, citations: Vec<Value>) -> Value {
    let nodes: Vec<_> = view.nodes.iter().map(|n| json!({
        "key": reference(&n.key), "label": n.node.label, "citations": references(&n.node.citations),
        "score": n.score, "hops": n.hops,
    })).collect();
    let edges: Vec<_> = view.edges.iter().map(|e| json!({
        "key": reference(&e.key), "label": e.relation.label, "citations": references(&e.relation.citations),
        "from": reference(&e.relation.from), "to": reference(&e.relation.to),
    })).collect();
    json!({
        "schema": view.schema, "scopeEpoch": view.epoch.to_string(),
        "configRevision": view.version.config_revision.to_string(),
        "publication": view.version.publication.to_string(), "authority": view.version.authority.to_string(),
        "nodes": nodes, "edges": edges, "citations": citations, "truncated": view.truncated,
    })
}
