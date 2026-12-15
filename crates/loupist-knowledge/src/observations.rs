use crate::{
    assets::asset_id,
    fingerprint, id, json,
    records::{currency, now_us, text},
    scope::Session,
    AssetKind, Context, Error, Original, Result, Store, VerifiedOriginal,
};
use rusqlite::{
    params, OptionalExtension,
    TransactionBehavior::{Deferred, Immediate},
};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Decimal {
    pub value: String,
    pub scale: u8,
}

impl Decimal {
    pub(crate) fn validate(&self) -> Result<()> {
        let unsigned = self.value.strip_prefix('-').unwrap_or(&self.value);
        let (integer, fraction) = match unsigned.split_once('.') {
            Some((_, "")) => return Err(Error::Invalid),
            Some(parts) => parts,
            None => (unsigned, ""),
        };
        if integer.is_empty()
            || integer.len() + fraction.len() > 128
            || !integer
                .bytes()
                .chain(fraction.bytes())
                .all(|b| b.is_ascii_digit())
            || fraction.len() != usize::from(self.scale)
        {
            return Err(Error::Invalid);
        }
        Ok(())
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Denomination {
    NonMonetary,
    Currency(String),
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Measurement {
    pub asset_id: String,
    pub metric: String,
    pub start_us: i64,
    pub end_us: i64,
    pub basis: String,
    pub measurement_scope: String,
    pub unit: String,
    pub denomination: Denomination,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ObservationRecord {
    pub version: u32,
    pub measurement: Measurement,
    pub value: Decimal,
    pub complete: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Observation {
    pub stream: String,
    pub revision: i64,
    pub recorded_us: i64,
    pub record: ObservationRecord,
    pub original: Original,
}

impl ObservationRecord {
    fn validate(&self, s: &Session<'_>) -> Result<()> {
        if self.version != 1 {
            return Err(Error::Unsupported);
        }
        let m = &self.measurement;
        if !self.complete || m.start_us >= m.end_us {
            return Err(Error::Invalid);
        }
        asset_id(&m.asset_id)?;
        for label in [&m.metric, &m.basis, &m.measurement_scope, &m.unit] {
            text(label)?;
        }
        if let Denomination::Currency(code) = &m.denomination {
            currency(code)?;
        }
        self.value.validate()?;
        if let AssetKind::Listing { validity, .. } = s.asset(&m.asset_id)?.identity.kind {
            if m.start_us < validity.from_us || validity.until_us.is_some_and(|end| m.end_us > end)
            {
                return Err(Error::Invalid);
            }
        }
        Ok(())
    }
}

impl Store {
    /// A stream identifies one witness lineage. Revision zero starts an independent reading.
    pub fn record_observation(
        &mut self,
        ctx: &Context,
        stream: &str,
        expected_revision: i64,
        source: &VerifiedOriginal,
    ) -> Result<Observation> {
        self.transaction(ctx, Immediate, |s| {
            id(stream)?;
            if expected_revision < 0 {
                return Err(Error::Invalid);
            }
            let revision = expected_revision.checked_add(1).ok_or(Error::Invalid)?;
            let original = &source.0;
            let (record, witness) = s.original::<ObservationRecord>(original)?;
            record.validate(s)?;
            let digest = fingerprint(
                "observation",
                (&s.scope, &s.principal, s.epoch, stream, revision, original),
            )?;
            let prior: Option<String> =
                s.db.query_row(
                    "SELECT request_digest FROM observation
                     WHERE scope=? AND stream=? AND revision=?",
                    params![s.scope, stream, revision],
                    |row| row.get(0),
                )
                .optional()?;
            if let Some(saved) = prior {
                let mut history = s.history(stream, i64::MAX, revision)?;
                if digest != saved {
                    return Err(Error::RequestConflict);
                }
                return history.pop().ok_or(Error::Storage);
            }

            let history = s.history(stream, i64::MAX, i64::MAX)?;
            let previous = history.last();
            if previous.map_or(0, |p| p.revision) != expected_revision {
                return Err(Error::HeadConflict);
            }
            if let Some(p) = previous {
                if record.measurement != p.record.measurement
                    || original.published_us < p.original.published_us
                {
                    return Err(Error::Invalid);
                }
            }
            let recorded_us =
                now_us()?.max(previous.map_or(0, |p| p.recorded_us.saturating_add(1)));
            let mut trust = s.trust(&original.pin.object)?;
            trust.include(&s.asset_trust(&record.measurement.asset_id)?);
            if let Some(previous)=previous{
                let prior=s.db.query_row(
                    "SELECT origin_taint_json,authority_rank FROM observation
                     WHERE scope=? AND stream=? AND revision=?",
                    params![s.scope,stream,previous.revision],
                    |r| Ok(crate::belief::Trust::stored_or_restricted(r.get::<_,Option<String>>(0)?.as_deref(),r.get(1)?))
                )?;
                trust.include(&prior);
            }
            let changed = s.db.execute(
                "INSERT INTO observation (scope,stream,revision,asset_id,recorded_us,witness,
                 original,principal,request_digest,origin_taint_json,authority_rank) VALUES (?,?,?,?,?,?,?,?,?,?,?)
                 ON CONFLICT(scope,witness) DO NOTHING",
                params![
                    s.scope,
                    stream,
                    revision,
                    record.measurement.asset_id,
                    recorded_us,
                    witness,
                    json(original)?,
                    s.principal,
                    digest,
                    json(&trust.origins)?,
                    trust.rank as u8
                ],
            )?;
            if changed != 1 {
                return Err(Error::RequestConflict);
            }
            Ok(Observation {
                stream: stream.to_owned(),
                revision,
                recorded_us,
                record,
                original: original.clone(),
            })
        })
    }

    pub fn observation_history(
        &mut self,
        ctx: &Context,
        stream: &str,
        known_at_us: i64,
    ) -> Result<Vec<Observation>> {
        self.transaction(ctx, Deferred, |s| s.history(stream, known_at_us, i64::MAX))
    }

    /// Never substitute a superseded value when the correction cannot be authorized.
    pub fn observation_as_of(
        &mut self,
        ctx: &Context,
        stream: &str,
        effective_us: i64,
        known_at_us: i64,
    ) -> Result<Option<Observation>> {
        Ok(self
            .observation_history(ctx, stream, known_at_us)?
            .pop()
            .filter(|v| {
                let m = &v.record.measurement;
                (m.start_us..m.end_us).contains(&effective_us)
            }))
    }
}

impl Session<'_> {
    fn history(
        &self,
        stream: &str,
        known_at_us: i64,
        through_revision: i64,
    ) -> Result<Vec<Observation>> {
        id(stream)?;
        let mut stmt = self.db.prepare(
            "SELECT revision,recorded_us,original FROM observation
             WHERE scope=? AND stream=? AND recorded_us<=? AND revision<=? ORDER BY revision",
        )?;
        let mut rows = stmt.query(params![self.scope, stream, known_at_us, through_revision])?;
        let mut history = Vec::new();
        while let Some(row) = rows.next()? {
            let (record, original) =
                self.shared_original::<ObservationRecord>(&row.get::<_, String>(2)?)?;
            if history.is_empty() {
                self.asset(&record.measurement.asset_id)?;
            }
            history.push(Observation {
                stream: stream.to_owned(),
                revision: row.get(0)?,
                recorded_us: row.get(1)?,
                record,
                original,
            });
        }
        Ok(history)
    }
}
