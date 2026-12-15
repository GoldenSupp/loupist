use crate::{
    fingerprint, json,
    records::{currency, now_us, text},
    scope::Session,
    Context, Error, Original, Result, Store, VerifiedOriginal,
};
use rusqlite::{
    params, OptionalExtension,
    TransactionBehavior::{Deferred, Immediate},
};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Validity {
    pub from_us: i64,
    pub until_us: Option<i64>,
}

impl Validity {
    pub(crate) fn validate(&self) -> Result<()> {
        if self.until_us.is_some_and(|end| end <= self.from_us) {
            return Err(Error::Invalid);
        }
        Ok(())
    }

    pub(crate) fn includes(&self, at: i64) -> bool {
        self.from_us <= at && self.until_us.is_none_or(|end| at < end)
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Identifier {
    pub scheme: String,
    pub namespace: String,
    pub provider: String,
    pub value: String,
    pub validity: Option<Validity>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SecurityLink {
    pub relation: String,
    pub security_id: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum AssetKind {
    Issuer,
    Instrument {
        category: String,
    },
    Security {
        issuer_id: String,
        share_class: Option<String>,
        underlying: Option<SecurityLink>,
    },
    Listing {
        security_id: String,
        venue: String,
        currency: String,
        validity: Validity,
    },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Identity {
    pub version: u32,
    pub kind: AssetKind,
    pub names: Vec<String>,
    pub identifiers: Vec<Identifier>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Asset {
    pub asset_id: String,
    pub recorded_us: i64,
    pub identity: Identity,
    pub original: Original,
}

pub(crate) fn asset_id(value: &str) -> Result<()> {
    if value.len() != 32
        || !value
            .bytes()
            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
    {
        return Err(Error::Invalid);
    }
    Ok(())
}

impl Identity {
    fn validate(&self) -> Result<()> {
        if self.version != 1 {
            return Err(Error::Unsupported);
        }
        if self.names.len() + self.identifiers.len() > 64
            || self.names.is_empty() && self.identifiers.is_empty()
        {
            return Err(Error::Invalid);
        }
        for name in &self.names {
            text(name)?;
        }
        for identifier in &self.identifiers {
            for part in [
                &identifier.scheme,
                &identifier.namespace,
                &identifier.provider,
                &identifier.value,
            ] {
                text(part)?;
            }
            if let Some(interval) = &identifier.validity {
                interval.validate()?;
            }
        }
        match &self.kind {
            AssetKind::Issuer => (),
            AssetKind::Instrument { category } => text(category)?,
            AssetKind::Security {
                share_class,
                underlying,
                ..
            } => {
                if let Some(class) = share_class {
                    text(class)?;
                }
                if let Some(link) = underlying {
                    text(&link.relation)?;
                }
            }
            AssetKind::Listing {
                venue,
                currency: code,
                validity,
                ..
            } => {
                text(venue)?;
                currency(code)?;
                validity.validate()?;
            }
        }
        Ok(())
    }

    fn matches(&self, term: &str, at: i64) -> bool {
        if let AssetKind::Listing { validity, .. } = &self.kind {
            if !validity.includes(at) {
                return false;
            }
        }
        self.names.iter().any(|name| name == term)
            || self.identifiers.iter().any(|key| {
                key.value == term && key.validity.as_ref().is_none_or(|v| v.includes(at))
            })
    }
}

impl Store {
    /// Host-only explicit registration. A second scope needs its own verified original.
    pub fn register_asset(
        &mut self,
        ctx: &Context,
        key: &str,
        source: &VerifiedOriginal,
    ) -> Result<Asset> {
        self.transaction(ctx, Immediate, |s| {
            asset_id(key)?;
            let (identity, witness) = s.original::<Identity>(&source.0)?;
            identity.validate()?;
            s.check_links(&identity.kind, 0)?;
            let hash = fingerprint("asset", &identity)?;
            let host = &ctx.scope.host_id;
            s.db.execute(
                "INSERT INTO asset_identity (host,asset_id,identity_digest) VALUES (?,?,?)
                 ON CONFLICT(host,asset_id) DO NOTHING",
                params![host, key, hash],
            )?;
            let saved: String = s.db.query_row(
                "SELECT identity_digest FROM asset_identity WHERE host=? AND asset_id=?",
                params![host, key],
                |r| r.get(0),
            )?;
            if hash != saved {
                return Err(Error::RequestConflict);
            }
            let recorded_us = now_us()?;
            let inserted = s.db.execute(
                "INSERT INTO asset_source (scope,host,asset_id,witness,original,principal,recorded_us)
                 VALUES (?,?,?,?,?,?,?)
                 ON CONFLICT DO NOTHING",
                params![s.scope, host, key, witness, json(&source.0)?, s.principal, recorded_us],
            )?;
            if inserted == 0 {
                return match s.asset(key) {
                    Ok(asset) if asset.original == source.0 => Ok(asset),
                    Ok(_) | Err(Error::Missing) => Err(Error::RequestConflict),
                    Err(error) => Err(error),
                };
            }
            Ok(Asset {
                asset_id: key.to_owned(),
                recorded_us,
                identity,
                original: source.0.clone(),
            })
        })
    }

    pub fn asset(&mut self, ctx: &Context, key: &str) -> Result<Asset> {
        self.transaction(ctx, Deferred, |s| s.asset(key))
    }

    /// Exact spelling yields candidates only. The caller explicitly selects an opaque ID.
    pub fn asset_candidates(
        &mut self,
        ctx: &Context,
        term: &str,
        at_us: i64,
    ) -> Result<Vec<Asset>> {
        self.transaction(ctx, Deferred, |s| s.asset_candidates(term, at_us))
    }
}

impl Session<'_> {
    pub(crate) fn asset_candidates(&self, term: &str, at_us: i64) -> Result<Vec<Asset>> {
        text(term)?;
        let mut stmt = self
            .db
            .prepare("SELECT asset_id FROM asset_source WHERE scope=? ORDER BY asset_id")?;
        let ids = stmt.query_map([&self.scope], |r| r.get::<_, String>(0))?;
        let mut candidates = vec![];
        for key in ids {
            match self.asset(&key?) {
                Ok(asset) if asset.identity.matches(term, at_us) => candidates.push(asset),
                Ok(_) | Err(Error::Denied | Error::Unavailable) => (),
                Err(e) => return Err(e),
            }
        }
        Ok(candidates)
    }

    pub(crate) fn asset(&self, key: &str) -> Result<Asset> {
        self.load_asset(key, 0)
    }

    fn load_asset(&self, key: &str, depth: u8) -> Result<Asset> {
        asset_id(key)?;
        if depth > 8 {
            return Err(Error::Invalid);
        }
        let (raw, recorded_us): (String, i64) = self
            .db
            .query_row(
                "SELECT original,recorded_us FROM asset_source WHERE scope=? AND asset_id=?",
                params![self.scope, key],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?
            .ok_or(Error::Missing)?;
        let (identity, original) = self.shared_original::<Identity>(&raw)?;
        self.check_links(&identity.kind, depth)?;
        Ok(Asset {
            asset_id: key.to_owned(),
            recorded_us,
            identity,
            original,
        })
    }

    pub(crate) fn asset_trust(&self, key: &str) -> Result<crate::belief::Trust> {
        let asset = self.asset(key)?;
        let mut trust = self.trust(&asset.original.pin.object)?;
        match asset.identity.kind {
            AssetKind::Issuer | AssetKind::Instrument { .. } => (),
            AssetKind::Listing { security_id, .. } => {
                trust.include(&self.asset_trust(&security_id)?)
            }
            AssetKind::Security {
                issuer_id,
                underlying,
                ..
            } => {
                trust.include(&self.asset_trust(&issuer_id)?);
                if let Some(link) = underlying {
                    trust.include(&self.asset_trust(&link.security_id)?);
                }
            }
        }
        Ok(trust)
    }

    fn check_links(&self, kind: &AssetKind, depth: u8) -> Result<()> {
        let security = |key: &str| {
            if !matches!(
                self.load_asset(key, depth + 1)?.identity.kind,
                AssetKind::Security { .. }
            ) {
                return Err(Error::Invalid);
            }
            Ok(())
        };
        match kind {
            AssetKind::Issuer | AssetKind::Instrument { .. } => (),
            AssetKind::Security {
                issuer_id,
                underlying,
                ..
            } => {
                if self.load_asset(issuer_id, depth + 1)?.identity.kind != AssetKind::Issuer {
                    return Err(Error::Invalid);
                }
                if let Some(link) = underlying {
                    security(&link.security_id)?;
                }
            }
            AssetKind::Listing { security_id, .. } => security(security_id)?,
        }
        Ok(())
    }
}
