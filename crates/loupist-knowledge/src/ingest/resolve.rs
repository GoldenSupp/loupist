use super::{key, parse::Row};
use crate::{
    digest, fingerprint,
    identity_review::group_prefix,
    records::{currency, text},
    scope::Session,
    AssetKind, SecurityLink, Validity,
};
use serde::{Deserialize, Serialize};
use std::sync::LazyLock;

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Alias {
    pub lang: String,
    pub script: String,
    pub name: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Issuer {
    id: String,
    revision: u64,
    modified: String,
    lei: String,
    aliases: Vec<Alias>,
    listings: Vec<Listing>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Listing {
    venue: String,
    ticker: String,
    symbol: String,
    currency: String,
    terms: String,
}

static PACK: LazyLock<Vec<Issuer>> = LazyLock::new(|| {
    let bytes = include_bytes!("../../data/global_issuers.v1.json");
    assert_eq!(
        digest(bytes),
        include_str!("../../data/global_issuers.v1.json.sha256").trim()
    );
    serde_json::from_slice(bytes).expect("checked issuer pack")
});

pub(super) fn known_ticker(code: &str) -> bool {
    PACK.iter()
        .any(|issuer| issuer.listings.iter().any(|l| l.ticker == code))
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Subject {
    pub name: String,
    pub asset_id: String,
    pub assets: Vec<(String, AssetKind)>,
    pub aliases: Vec<Alias>,
    pub reference: String,
    pub symbol: Option<String>,
}

fn id(level: &str, parts: &[&str]) -> String {
    fingerprint(level, parts).unwrap()[..32].to_string()
}
fn security(issuer: &str, terms: &str) -> String {
    id("security", &[issuer, terms])
}

fn instrument(row: &Row, category: &str) -> Option<Subject> {
    let entity = row.get("entity");
    let symbol = row.get("symbol");
    let name = entity.or(symbol)?;
    if row.get("lei").is_some() {
        return None;
    }
    if let Some(code) = row.get("quoteCurrency") {
        currency(code).ok()?;
    }
    // Symbols can be reused across networks, products, venues and quote units.
    let parts = [
        category,
        symbol.unwrap_or_default(),
        entity.unwrap_or_default(),
        row.get("venue").unwrap_or_default(),
        row.get("terms").unwrap_or_default(),
        row.get("quoteCurrency").unwrap_or_default(),
    ];
    for part in parts.iter().filter(|s| !s.is_empty()) {
        if part.len() > 96 {
            return None;
        }
        text(part).ok()?;
    }
    let asset_id = id("instrument", &parts);
    Some(Subject {
        name: name.into(),
        assets: vec![(
            asset_id.clone(),
            AssetKind::Instrument {
                category: category.into(),
            },
        )],
        asset_id,
        aliases: vec![],
        reference: "instrument".into(),
        symbol: symbol.map(str::to_owned),
    })
}

pub(super) fn resolve(row: &Row, at: i64, session: Option<&Session<'_>>) -> Option<Subject> {
    if let Some(category) = row.get("instrument") {
        return instrument(row, category);
    }
    let entity = row.get("entity");
    let symbol = row.get("symbol");
    let lei = row.get("lei");
    let term = entity.or(symbol).or(lei)?;
    let normalized = key(term);
    let mut hits = vec![];
    let grouped = group_prefix(&normalized);
    for issuer in PACK.iter() {
        if lei.is_some_and(|v| v != issuer.lei)
            || entity.is_some_and(|_| !issuer.aliases.iter().any(|a| key(&a.name) == normalized))
        {
            continue;
        }
        let issuer_id = id("issuer", &[&issuer.lei]);
        let subject = Subject {
            name: issuer.aliases.first()?.name.clone(),
            asset_id: issuer_id.clone(),
            aliases: issuer.aliases.clone(),
            reference: format!(
                "{}@{} {} {}",
                issuer.id, issuer.revision, issuer.modified, issuer.lei
            ),
            assets: vec![(issuer_id.clone(), AssetKind::Issuer)],
            symbol: None,
        };
        if let Some(code) = symbol {
            for l in &issuer.listings {
                if (l.symbol != code && !(l.ticker == code && row.get("venue") == Some(&l.venue)))
                    || row.get("venue").is_some_and(|v| v != l.venue)
                    || row.get("quoteCurrency").is_some_and(|v| v != l.currency)
                    || row.get("terms").is_some_and(|v| v != l.terms)
                {
                    continue;
                }
                let mut item = subject.clone();
                let sec = security(&issuer_id, &l.terms);
                let underlying = (l.terms == "ADR").then(|| {
                    let ordinary = security(&issuer_id, "ordinary");
                    item.assets.push((
                        ordinary.clone(),
                        AssetKind::Security {
                            issuer_id: issuer_id.clone(),
                            share_class: Some("ordinary".into()),
                            underlying: None,
                        },
                    ));
                    SecurityLink {
                        relation: "depositary_receipt".into(),
                        security_id: ordinary,
                    }
                });
                item.assets.push((
                    sec.clone(),
                    AssetKind::Security {
                        issuer_id: issuer_id.clone(),
                        share_class: Some(l.terms.clone()),
                        underlying,
                    },
                ));
                item.asset_id = id("listing", &[&sec, &l.venue, &l.ticker, &l.currency]);
                item.symbol = Some(l.symbol.clone());
                item.assets.push((
                    item.asset_id.clone(),
                    AssetKind::Listing {
                        security_id: sec,
                        venue: l.venue.clone(),
                        currency: l.currency.clone(),
                        validity: Validity {
                            from_us: at,
                            until_us: None,
                        },
                    },
                ));
                hits.push(item);
            }
        } else if ["venue", "quoteCurrency", "terms"]
            .iter()
            .all(|k| !row.cells.contains_key(*k))
        {
            hits.push(subject);
        }
    }
    if grouped && hits.is_empty() {
        return None;
    }
    if let Some(s) = session {
        let local = s.local_candidates(term, at).ok()?;
        if !local.is_empty() {
            if !hits.is_empty()
                || local.len() != 1
                || grouped
                || symbol.is_some()
                || lei.is_some()
                || term.len() > 96
                || ["venue", "quoteCurrency", "terms"]
                    .iter()
                    .any(|k| row.cells.contains_key(*k))
            {
                return None;
            }
            return Some(Subject {
                name: term.into(),
                asset_id: local[0].asset_id().into(),
                assets: vec![],
                aliases: vec![],
                reference: "local".into(),
                symbol: None,
            });
        }
    }
    (hits.len() == 1).then(|| hits.remove(0))
}
