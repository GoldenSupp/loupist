use crate::{belief::Trust, digest, json, scope::Session, Context, Error, Pin, Result, Store};
use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Operation {
    Page {
        after: i64,
        generation: Option<i64>,
    },
    Import {
        source: String,
        digest: String,
    },
    Reserve {
        generation: i64,
        request_id: String,
        fingerprint: String,
    },
    Append {
        generation: i64,
        change: Value,
        fingerprint: String,
    },
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Journal {
    pub destination: String,
    pub view: String,
    pub operation: Operation,
}

fn field<'a>(value: &'a Value, key: &str) -> Result<&'a str> {
    value[key]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or(Error::Invalid)
}

fn parse_pin(raw: &Value) -> Result<Pin> {
    let mut value = raw.clone();
    let epoch = field(raw, "grantEpoch")?
        .parse::<i64>()
        .map_err(|_| Error::Invalid)?;
    value["grantEpoch"] = json!(epoch);
    serde_json::from_value(value).map_err(|_| Error::Invalid)
}

impl Store {
    pub fn journal(
        &mut self,
        ctx: &Context,
        head: (i64, i64),
        request: Journal,
        live: impl Fn() -> bool,
    ) -> Result<Value> {
        let Journal {
            destination,
            view,
            operation,
        } = request;
        let d = destination.as_str();
        if d.len() != 64
            || !d.bytes().all(|b| b.is_ascii_hexdigit())
            || !matches!(view.as_str(), "world" | "lens")
        {
            return Err(Error::Invalid);
        }
        self.author_transaction(ctx, Some(head), &live, |s, _| {
            transact(s, head, d, &view, operation, &live)
        })
    }
}

fn transact(
    s: &Session<'_>,
    head: (i64, i64),
    d: &str,
    view: &str,
    operation: Operation,
    live: &impl Fn() -> bool,
) -> Result<Value> {
    let ctx = s.ctx;
    let db = s.db;
    let prior = db
        .query_row(
            "SELECT seq,generation,scope,viewer,view,epoch,config_revision
             FROM world_head WHERE destination=?",
            [d],
            |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, i64>(5)?,
                    r.get::<_, i64>(6)?,
                ))
            },
        )
        .optional()?;
    let (mut seq, generation) =
        if let Some((seq, generation, scope, viewer, kind, epoch, revision)) = prior {
            if scope != s.scope
                || viewer != ctx.viewer_id
                || kind != view
                || head != (epoch, revision)
            {
                return Err(Error::Denied);
            }
            (seq, generation)
        } else if matches!(operation, Operation::Import { .. }) {
            db.execute(
                "INSERT INTO world_head(destination,scope,viewer,view,epoch,config_revision)
             VALUES(?,?,?,?,?,?)",
                params![d, s.scope, ctx.viewer_id, view, head.0, head.1],
            )?;
            (0, 0)
        } else if matches!(
            operation,
            Operation::Page {
                after: 0,
                generation: None
            }
        ) {
            return Ok(Value::Null);
        } else {
            return Err(Error::HeadConflict);
        };
    match operation {
        Operation::Page {
            after,
            generation: expected,
        } => {
            if after < 0
                || after > seq
                || expected.is_some_and(|g| g != generation)
                || (after > 0 && expected.is_none())
            {
                return Err(Error::HeadConflict);
            }
            let mut stmt = db.prepare(
                "SELECT seq,body,checksum,origin_taint_json,authority_rank
                 FROM world_revision WHERE destination=? AND seq>? ORDER BY seq LIMIT 16",
            )?;
            let mut rows = stmt.query(params![d, after])?;
            let mut changes = vec![];
            let mut origins = vec![];
            while let Some(row) = rows.next()? {
                let body: String = row.get(1)?;
                if row.get::<_, i64>(0)? != after + changes.len() as i64 + 1
                    || digest(body.as_bytes()) != row.get::<_, String>(2)?
                {
                    return Err(Error::Storage);
                }
                let change: Value = serde_json::from_str(&body).map_err(|_| Error::Storage)?;
                if let Some(pin) = change.get("pin") {
                    s.verify_author_pin(&parse_pin(pin)?)?;
                }
                changes.push(change);
                origins.push(
                    Trust::stored(row.get::<_, Option<String>>(3)?.as_deref(), row.get(4)?).origins,
                );
            }
            if after < seq && changes.is_empty() {
                return Err(Error::Storage);
            }
            let mut pending = vec![];
            if after == 0 {
                let mut stmt = db.prepare(
                    "SELECT request,fingerprint FROM world_receipt
                     WHERE destination=? AND seq IS NULL ORDER BY request",
                )?;
                let mut rows = stmt.query([d])?;
                while let Some(row) = rows.next()? {
                    pending.push(json!({"requestId":row.get::<_,String>(0)?,"fingerprint":row.get::<_,String>(1)?}));
                }
            }
            let source_digest: String = db.query_row(
                "SELECT source_digest FROM journal_import WHERE destination=?",
                [d],
                |r| r.get(0),
            )?;
            return Ok(json!({
                "seq": seq, "generation": generation, "changes": changes,
                "pending": pending, "origins": origins, "sourceDigest": source_digest
            }));
        }
        Operation::Import {
            source,
            digest: hash,
        } => {
            if source.len() > 524288 || digest(source.as_bytes()) != hash {
                return Err(Error::Invalid);
            }
            if generation != 0 {
                let same: bool = db.query_row(
                    "SELECT source_digest=? AND source_body=? FROM journal_import WHERE destination=?",
                    params![hash, source.as_bytes(), d],
                    |r| r.get(0),
                )?;
                return if same {
                    Ok(json!(generation))
                } else {
                    Err(Error::RequestConflict)
                };
            }
            if !source.is_empty() {
                let data: Value = serde_json::from_str(&source).map_err(|_| Error::Invalid)?;
                if data["schema"] != 1
                    || data["destination"] != d
                    || data["config"]
                        != json!({"scopeEpoch":head.0.to_string(),"configRevision":head.1.to_string()})
                {
                    return Err(Error::Invalid);
                }
                for row in data["pending"].as_array().ok_or(Error::Invalid)? {
                    reserve(s, d, field(row, "requestId")?, field(row, "fingerprint")?)?;
                }
                for change in data["changes"].as_array().ok_or(Error::Invalid)? {
                    if !live() {
                        return Err(Error::Denied);
                    }
                    seq += 1;
                    append(s, d, view, seq, change, None)?;
                }
            }
            db.execute(
                "INSERT INTO journal_import VALUES(?,?,?,?)",
                params![d, hash, source.as_bytes(), seq],
            )?;
        }
        Operation::Reserve {
            generation: expected,
            request_id,
            fingerprint,
        } if generation == expected => {
            reserve(s, d, &request_id, &fingerprint)?;
        }
        Operation::Append {
            generation: expected,
            change,
            fingerprint,
        } if generation == expected => {
            seq += 1;
            append(s, d, view, seq, &change, Some(&fingerprint))?;
        }
        _ => return Err(Error::HeadConflict),
    }
    db.execute(
        "UPDATE world_head SET seq=?, generation=generation+1 WHERE destination=?",
        params![seq, d],
    )?;
    Ok(json!(generation + 1))
}

fn reserve(s: &Session<'_>, d: &str, id: &str, hash: &str) -> Result<()> {
    if id.is_empty() || hash.len() != 64 {
        return Err(Error::Invalid);
    }
    s.db.execute(
        "INSERT INTO world_receipt(destination,request,fingerprint) VALUES(?,?,?)",
        params![d, id, hash],
    )?;
    Ok(())
}
fn append(
    s: &Session<'_>,
    d: &str,
    view: &str,
    seq: i64,
    change: &Value,
    fingerprint: Option<&str>,
) -> Result<()> {
    let db = s.db;
    let edit = &change["edit"];
    let request = field(edit, "requestId")?;
    if field(change, "author")? != s.ctx.viewer_id {
        return Err(Error::Denied);
    }
    let withdrawn = field(edit, "op")? == "remove";
    let mut trust = Trust::restricted();
    let (revision, previous) = if withdrawn {
        (request, Some(field(edit, "revisionId")?))
    } else {
        if edit["op"] != "save"
            || edit["reviewed"] != true
            || (view == "lens") != edit.get("lens").is_some()
        {
            return Err(Error::Invalid);
        }
        let pin = parse_pin(&change["pin"])?;
        s.verify_author_pin(&pin)?;
        if pin.digest != digest(field(edit, "source")?.as_bytes()) {
            return Err(Error::Divergent);
        }
        trust = s.trust(&pin.object)?;
        if fingerprint.is_none() {
            trust.include(&Trust::restricted());
        }
        (
            field(&change["pin"]["object"], "revision")?,
            edit["previousRevisionId"].as_str(),
        )
    };
    let mut parents = vec![];
    if view == "lens" && !withdrawn {
        for parent in edit["lens"]["requires"].as_array().ok_or(Error::Invalid)? {
            parents.push(parent.as_str().ok_or(Error::Invalid)?);
        }
    }
    for id in previous.into_iter().chain(parents.iter().copied()) {
        let prior = db.query_row(
            "SELECT origin_taint_json,authority_rank FROM world_revision
             WHERE destination=? AND revision=? AND withdrawn=0",
            params![d, id],
            |r| {
                Ok(Trust::stored(
                    r.get::<_, Option<String>>(0)?.as_deref(),
                    r.get(1)?,
                ))
            },
        )?;
        trust.include(&prior);
    }
    let origins = json(&trust.origins)?;
    let rank = trust.rank as u8;
    let body = json(change)?;
    db.execute(
        "INSERT INTO world_revision VALUES(?,?,?,?,?,?,?,?,?)",
        params![
            d,
            seq,
            revision,
            previous,
            withdrawn,
            body,
            digest(body.as_bytes()),
            origins,
            rank
        ],
    )?;
    if !withdrawn {
        for (endpoint, name) in ["from", "to"].iter().enumerate() {
            db.execute(
                "INSERT INTO world_node VALUES(?,?,?,?)",
                params![d, seq, endpoint as i64, field(edit, name)?],
            )?;
        }
        db.execute(
            "INSERT INTO world_edge VALUES(?,?,?,?,?)",
            params![d, seq, field(edit, "relation")?, origins, rank],
        )?;
        db.execute(
            "INSERT INTO world_pin VALUES(?,?,?)",
            params![d, seq, json(&change["pin"])?],
        )?;
        for id in parents {
            db.execute("INSERT INTO lens_parent VALUES(?,?,?)", params![d, seq, id])?;
        }
    }
    if !withdrawn && fingerprint.is_some() {
        let changed = db.execute(
            "UPDATE world_receipt SET seq=?
             WHERE destination=? AND request=? AND fingerprint=? AND seq IS NULL",
            params![seq, d, request, fingerprint],
        )?;
        if changed != 1 {
            return Err(Error::RequestConflict);
        }
    } else {
        db.execute(
            "INSERT INTO world_receipt VALUES(?,?,?,?)",
            params![d, request, fingerprint, seq],
        )?;
    }
    db.execute(
        "INSERT INTO world_event(destination,seq) VALUES(?,?)",
        params![d, seq],
    )?;
    Ok(())
}
