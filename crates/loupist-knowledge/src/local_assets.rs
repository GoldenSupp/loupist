use crate::{
    assets::asset_id,
    digest, fingerprint, id, json,
    records::{currency, now_us, text},
    scope::Session,
    Actor, Asset, AssetKind, Context, Error, FigiLevel, OpenFigiEvidence, Original, Result, Store,
    Validity, VerifiedOriginal,
};
use rusqlite::{
    params, OptionalExtension,
    TransactionBehavior::{Deferred, Immediate},
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum LocalKind {
    UnlistedSecurity {
        issuer_id: Option<String>,
        share_class: Option<String>,
        series: Option<String>,
        rights: Option<String>,
    },
    Individual {
        category: String,
    },
    Composite {
        security_id: String,
        market: String,
    },
    TradingVenue {
        security_id: String,
        composite_id: Option<String>,
        venue: String,
        currency: String,
    },
    CryptoAsset {
        network: Option<String>,
        contract: Option<String>,
    },
    Currency {
        code: String,
    },
    CryptoPair {
        base_id: String,
        quote_id: String,
    },
    CryptoProduct {
        pair_id: String,
        venue: String,
        product: String,
    },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LocalIdentity {
    pub version: u32,
    pub name: String,
    pub kind: LocalKind,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAsset {
    pub asset_id: String,
    pub recorded_us: i64,
    pub identity: LocalIdentity,
    pub original: Original,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum AssetSubject {
    Registered(Asset),
    Local(LocalAsset),
}

impl AssetSubject {
    pub fn asset_id(&self) -> &str {
        match self {
            Self::Registered(a) => &a.asset_id,
            Self::Local(a) => &a.asset_id,
        }
    }

    pub fn figi_level(&self) -> Option<FigiLevel> {
        match self {
            Self::Registered(a) => match a.identity.kind {
                AssetKind::Issuer | AssetKind::Instrument { .. } => None,
                AssetKind::Security { .. } => Some(FigiLevel::ShareClass),
                AssetKind::Listing { .. } => Some(FigiLevel::TradingVenue),
            },
            Self::Local(a) => match a.identity.kind {
                LocalKind::UnlistedSecurity { .. } => Some(FigiLevel::ShareClass),
                LocalKind::Composite { .. } => Some(FigiLevel::Composite),
                LocalKind::TradingVenue { .. } => Some(FigiLevel::TradingVenue),
                LocalKind::CryptoAsset { .. } => Some(FigiLevel::CryptoAsset),
                LocalKind::CryptoPair { .. } => Some(FigiLevel::CryptoPair),
                LocalKind::CryptoProduct { .. } => Some(FigiLevel::CryptoProduct),
                LocalKind::Currency { .. } | LocalKind::Individual { .. } => None,
            },
        }
    }

    pub(crate) fn valid_at(&self, at_us: i64) -> bool {
        if let Self::Registered(asset) = self {
            if let AssetKind::Listing { validity, .. } = &asset.identity.kind {
                return validity.includes(at_us);
            }
        }
        true
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AssetAlias {
    pub version: u32,
    pub asset_id: String,
    pub language: String,
    pub spelling: String,
    pub validity: Option<Validity>,
}

impl AssetAlias {
    fn matches(&self, term: &str, at_us: i64) -> bool {
        self.spelling == term && self.validity.as_ref().is_none_or(|v| v.includes(at_us))
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AliasEntry {
    pub alias: AssetAlias,
    pub original: Original,
    pub recorded_us: i64,
}

impl Store {
    /// Host-only registration of an explicitly retained private original. The ID is never input.
    pub fn create_local_asset(
        &mut self,
        ctx: &Context,
        request_id: &str,
        source: &VerifiedOriginal,
    ) -> Result<LocalAsset> {
        self.transaction(ctx, Immediate, |s| {
            let (identity, witness) = s.original::<LocalIdentity>(&source.0)?;
            identity.validate(s, 0)?;
            let write = AssetWrite::new(s, request_id, &source.0, witness, "local", None)?;
            if let Some((key, _, _)) = write.replay(s)? {
                return s.local(&key, 0);
            }
            let key: String =
                s.db.query_row("SELECT lower(hex(randomblob(16)))", [], |r| r.get(0))?;
            let hash = fingerprint("private-asset", (&s.scope, &ctx.viewer_id, &identity))?;
            s.db.execute(
                "INSERT INTO asset_identity (host,asset_id,identity_digest) VALUES (?,?,?)",
                params![ctx.scope.host_id, key, hash],
            )?;
            let recorded_us = now_us()?;
            write.append(s, &key, recorded_us, Some(&identity.name), None)?;
            Ok(LocalAsset {
                asset_id: key,
                recorded_us,
                identity,
                original: source.0.clone(),
            })
        })
    }

    pub fn asset_subject(&mut self, ctx: &Context, key: &str) -> Result<AssetSubject> {
        self.transaction(ctx, Deferred, |s| s.subject(key, 0))
    }

    /// Host-only approval of an exact discovery hint. Aliases never establish a FIGI.
    pub fn add_asset_alias(
        &mut self,
        ctx: &Context,
        request_id: &str,
        source: &VerifiedOriginal,
    ) -> Result<AliasEntry> {
        self.transaction(ctx, Immediate, |s| {
            let (alias, witness) = s.original::<AssetAlias>(&source.0)?;
            if alias.version != 1 {
                return Err(Error::Unsupported);
            }
            text(&alias.language)?;
            text(&alias.spelling)?;
            if let Some(period) = &alias.validity {
                period.validate()?;
            }
            s.subject(&alias.asset_id, 0)?;
            let write = AssetWrite::new(s, request_id, &source.0, witness, "alias", None)?;
            let recorded_us = if let Some((_, _, recorded)) = write.replay(s)? {
                recorded
            } else {
                let recorded = now_us()?;
                write.append(s, &alias.asset_id, recorded, Some(&alias.spelling), None)?;
                recorded
            };
            Ok(AliasEntry {
                alias,
                original: source.0.clone(),
                recorded_us,
            })
        })
    }

    pub fn asset_aliases(&mut self, ctx: &Context, key: &str) -> Result<Vec<AliasEntry>> {
        self.transaction(ctx, Deferred, |s| {
            s.subject(key, 0)?;
            let mut stmt = s.db.prepare(
                "SELECT original,recorded_us FROM asset_record WHERE scope=? AND viewer=?
                 AND asset_id=? AND kind='alias' ORDER BY recorded_us,request_id",
            )?;
            let mut rows = stmt.query(params![s.scope, ctx.viewer_id, key])?;
            let mut entries = vec![];
            while let Some(row) = rows.next()? {
                match s.shared_original(&row.get::<_, String>(0)?) {
                    Ok((alias, original)) => entries.push(AliasEntry {
                        alias,
                        original,
                        recorded_us: row.get(1)?,
                    }),
                    Err(Error::Denied | Error::Unavailable) => (),
                    Err(e) => return Err(e),
                }
            }
            Ok(entries)
        })
    }

    /// Union of scoped catalog matches, private names and approved aliases in stable ID order.
    pub fn local_asset_candidates(
        &mut self,
        ctx: &Context,
        term: &str,
        at_us: i64,
    ) -> Result<Vec<AssetSubject>> {
        self.transaction(ctx, Deferred, |s| s.local_candidates(term, at_us))
    }
}
impl Session<'_> {
    pub(crate) fn local_candidates(&self, term: &str, at_us: i64) -> Result<Vec<AssetSubject>> {
        let s = self;
        let ctx = s.ctx;
        s.private_user()?;
        let mut found = BTreeMap::new();
        for asset in s.asset_candidates(term, at_us)? {
            found.insert(asset.asset_id.clone(), AssetSubject::Registered(asset));
        }
        let mut stmt = s.db.prepare(
            "SELECT asset_id,kind,original FROM asset_record WHERE scope=? AND viewer=?
                 AND lookup_digest=? AND kind IN ('local','alias')",
        )?;
        let mut rows = stmt.query(params![s.scope, ctx.viewer_id, digest(term.as_bytes())])?;
        while let Some(row) = rows.next()? {
            let key: String = row.get(0)?;
            if found.contains_key(&key) {
                continue;
            }
            let subject = match s.subject(&key, 0) {
                Ok(asset) if asset.valid_at(at_us) => asset,
                Ok(_) | Err(Error::Denied | Error::Unavailable) => continue,
                Err(e) => return Err(e),
            };
            if row.get::<_, String>(1)? == "alias" {
                match s.shared_original::<AssetAlias>(&row.get::<_, String>(2)?) {
                    Ok((a, _)) if a.matches(term, at_us) => (),
                    Ok(_) | Err(Error::Denied | Error::Unavailable) => continue,
                    Err(e) => return Err(e),
                }
            } else if !matches!(&subject, AssetSubject::Local(a) if a.identity.name == term) {
                continue;
            }
            found.insert(key, subject);
        }
        Ok(found.into_values().collect())
    }
}

impl LocalIdentity {
    fn validate(&self, s: &Session<'_>, depth: u8) -> Result<()> {
        if self.version != 1 {
            return Err(Error::Unsupported);
        }
        text(&self.name)?;
        let related = |key: &str| s.subject(key, depth + 1);
        let security = |key: &str| {
            if related(key)?.figi_level() != Some(FigiLevel::ShareClass) {
                return Err(Error::Invalid);
            }
            Ok(())
        };
        match &self.kind {
            LocalKind::UnlistedSecurity {
                issuer_id,
                share_class,
                series,
                rights,
            } => {
                for label in [share_class, series, rights].into_iter().flatten() {
                    text(label)?;
                }
                if let Some(key) = issuer_id {
                    if !matches!(related(key)?, AssetSubject::Registered(a) if a.identity.kind == AssetKind::Issuer)
                    {
                        return Err(Error::Invalid);
                    }
                }
            }
            LocalKind::Individual { category } => text(category)?,
            LocalKind::Composite {
                security_id,
                market,
            } => {
                security(security_id)?;
                text(market)?;
            }
            LocalKind::TradingVenue {
                security_id,
                composite_id,
                venue,
                currency: code,
            } => {
                security(security_id)?;
                text(venue)?;
                currency(code)?;
                if let Some(key) = composite_id {
                    if !matches!(s.local(key, depth + 1)?.identity.kind,
                        LocalKind::Composite { security_id: parent, .. } if parent == *security_id)
                    {
                        return Err(Error::Invalid);
                    }
                }
            }
            LocalKind::CryptoAsset { network, contract } => {
                if contract.is_some() && network.is_none() {
                    return Err(Error::Invalid);
                }
                for label in [network, contract].into_iter().flatten() {
                    text(label)?;
                }
            }
            LocalKind::Currency { code } => currency(code)?,
            LocalKind::CryptoPair { base_id, quote_id } => {
                let is_crypto = |key: &str| match s.local(key, depth + 1)?.identity.kind {
                    LocalKind::CryptoAsset { .. } => Ok(true),
                    LocalKind::Currency { .. } => Ok(false),
                    _ => Err(Error::Invalid),
                };
                let base = is_crypto(base_id)?;
                let quote = is_crypto(quote_id)?;
                if base_id == quote_id || !(base || quote) {
                    return Err(Error::Invalid);
                }
            }
            LocalKind::CryptoProduct {
                pair_id,
                venue,
                product,
            } => {
                text(venue)?;
                text(product)?;
                if !matches!(
                    s.local(pair_id, depth + 1)?.identity.kind,
                    LocalKind::CryptoPair { .. }
                ) {
                    return Err(Error::Invalid);
                }
            }
        }
        Ok(())
    }
}

impl Session<'_> {
    pub(crate) fn private_user(&self) -> Result<()> {
        if self.ctx.actor != Actor::User {
            return Err(Error::Denied);
        }
        Ok(())
    }

    pub(crate) fn subject(&self, key: &str, depth: u8) -> Result<AssetSubject> {
        self.private_user()?;
        match self.local(key, depth) {
            Ok(local) => Ok(AssetSubject::Local(local)),
            Err(Error::Missing) => self.asset(key).map(AssetSubject::Registered),
            Err(e) => Err(e),
        }
    }

    fn local(&self, key: &str, depth: u8) -> Result<LocalAsset> {
        asset_id(key)?;
        if depth > 3 {
            return Err(Error::Invalid);
        }
        let (raw, recorded_us): (String, i64) = self
            .db
            .query_row(
                "SELECT original,recorded_us FROM asset_record
             WHERE scope=? AND viewer=? AND asset_id=? AND kind='local'",
                params![self.scope, self.ctx.viewer_id, key],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?
            .ok_or(Error::Missing)?;
        let (identity, original) = self.shared_original::<LocalIdentity>(&raw)?;
        identity.validate(self, depth)?;
        Ok(LocalAsset {
            asset_id: key.to_owned(),
            recorded_us,
            identity,
            original,
        })
    }
}

pub(crate) struct AssetWrite<'a> {
    request_id: &'a str,
    original: &'a Original,
    witness: String,
    kind: &'static str,
    provider: Option<&'a OpenFigiEvidence>,
    digest: String,
}

impl<'a> AssetWrite<'a> {
    pub(crate) fn new(
        s: &Session<'_>,
        request_id: &'a str,
        original: &'a Original,
        witness: String,
        kind: &'static str,
        provider: Option<&'a OpenFigiEvidence>,
    ) -> Result<Self> {
        id(request_id)?;
        let digest = fingerprint(
            "asset-record",
            (
                &s.scope,
                &s.ctx.viewer_id,
                &s.ctx.caller_key,
                s.epoch,
                request_id,
                kind,
                original,
                provider,
            ),
        )?;
        Ok(Self {
            request_id,
            original,
            witness,
            kind,
            provider,
            digest,
        })
    }

    pub(crate) fn replay(&self, s: &Session<'_>) -> Result<Option<(String, i64, i64)>> {
        let prior =
            s.db.query_row(
                "SELECT asset_id,revision,recorded_us,request_digest FROM asset_record
             WHERE scope=? AND viewer=? AND request_id=?",
                params![s.scope, s.ctx.viewer_id, self.request_id],
                |r| Ok(((r.get(0)?, r.get(1)?, r.get(2)?), r.get::<_, String>(3)?)),
            )
            .optional()?;
        match prior {
            Some((_, saved)) if saved != self.digest => Err(Error::RequestConflict),
            Some((result, _)) => Ok(Some(result)),
            None => Ok(None),
        }
    }

    pub(crate) fn append(
        &self,
        s: &Session<'_>,
        key: &str,
        recorded_us: i64,
        term: Option<&str>,
        link: Option<(FigiLevel, i64)>,
    ) -> Result<()> {
        let level = link.map(|(level, _)| json(&level)).transpose()?;
        let revision = link.map_or(1, |(_, revision)| revision);
        let inserted = s.db.execute(
            "INSERT INTO asset_record (scope,viewer,host,asset_id,kind,level,revision,recorded_us,
             original,witness,provider_evidence,lookup_digest,principal,request_id,request_digest)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(scope,viewer,witness) DO NOTHING",
            params![
                s.scope,
                s.ctx.viewer_id,
                s.ctx.scope.host_id,
                key,
                self.kind,
                level,
                revision,
                recorded_us,
                json(self.original)?,
                self.witness,
                self.provider.map(json).transpose()?,
                term.map(|t| digest(t.as_bytes())),
                s.principal,
                self.request_id,
                self.digest
            ],
        )?;
        if inserted != 1 {
            return Err(Error::RequestConflict);
        }
        Ok(())
    }
}
