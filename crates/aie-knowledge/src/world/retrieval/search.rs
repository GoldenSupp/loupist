use super::{Facts, Result};
use caseless::Caseless;
use rusqlite::{params, Connection};
use std::collections::{BTreeMap, HashMap};
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};
use zhhz::{Config, Converter};

fn script(c: char) -> u8 {
    match c as u32 {
        0x3400..=0x9fff | 0xf900..=0xfaff | 0x20000..=0x323af => 1,
        0x3040..=0x309f => 2,
        0x30a0..=0x30ff => 3,
        0xac00..=0xd7af | 0x1100..=0x11ff => 4,
        _ => 0,
    }
}

pub(super) fn key(s: &str) -> String {
    s.trim().nfkc().default_case_fold().collect()
}

fn tokens(s: &str, document: bool) -> String {
    thread_local! { static SIMPLIFY: Converter = Converter::new(Config::T2s); }
    let mut text = key(s);
    if text.chars().any(|c| script(c) == 1) {
        text = SIMPLIFY.with(|c| c.convert(&text));
    }
    let mut out = String::new();
    let mut previous = None;
    let mut run = 0;
    for c in text.chars().chain([' ']) {
        let kind = script(c);
        if let Some(p) = previous {
            if kind != script(p) {
                if run == 1 && !document {
                    out.push(p);
                    out.push(' ');
                }
                previous = None;
                run = 0;
            }
        }
        if kind == 0 {
            if c.is_alphanumeric() {
                out.extend(std::iter::once(c).nfd().filter(|c| !is_combining_mark(*c)));
            } else if !is_combining_mark(c) {
                out.push(' ');
            }
            continue;
        }
        if let Some(p) = previous {
            out.extend([p, c, ' ']);
        } else {
            out.push(' ');
        }
        if document {
            out.extend([c, ' ']);
        }
        previous = Some(c);
        run += 1;
    }
    out
}

pub(super) struct Index {
    db: Connection,
    rows: BTreeMap<i64, String>,
}

pub(super) struct Match {
    pub seq: i64,
    pub score: f64,
    pub bm25: [Option<f64>; 2],
}

impl Index {
    pub fn new() -> Result<Self> {
        let db = Connection::open_in_memory()?;
        db.execute_batch("PRAGMA temp_store=MEMORY; PRAGMA trusted_schema=OFF;
            CREATE VIRTUAL TABLE temp.recall USING fts5(identifiers, themes, tokenize='unicode61 remove_diacritics 2')")?;
        Ok(Self {
            db,
            rows: BTreeMap::new(),
        })
    }

    pub fn update(&mut self, facts: &Facts) -> Result<()> {
        let tx = self.db.transaction()?;
        {
            let mut delete = tx.prepare("DELETE FROM temp.recall WHERE rowid=?")?;
            let mut insert =
                tx.prepare("INSERT INTO temp.recall(rowid,identifiers,themes) VALUES(?,?,?)")?;
            for (&id, hash) in &self.rows {
                if facts.get(&id).is_none_or(|f| f.checksum != *hash) {
                    delete.execute([id])?;
                }
            }
            for (&id, f) in facts {
                if self.rows.get(&id) == Some(&f.checksum) {
                    continue;
                }
                let mut names = format!(
                    "{} {} {}",
                    f.from,
                    f.aliases.join(" "),
                    f.citation.revision_id
                );
                if f.observation.is_none() {
                    names.push(' ');
                    names.push_str(&f.to);
                }
                let mut themes = format!("{} {} {}", f.relation, f.title, f.excerpt);
                if let Some(obs) = &f.observation {
                    if let Some(labels) = crate::ingest::metrics::labels(&obs.measurement.metric) {
                        themes.push(' ');
                        themes.push_str(&labels.join(" "));
                    }
                }
                insert.execute(params![id, tokens(&names, true), tokens(&themes, true)])?;
            }
        }
        tx.commit()?;
        self.rows = facts
            .iter()
            .map(|(&seq, f)| (seq, f.checksum.clone()))
            .collect();
        Ok(())
    }

    pub fn search(&self, text: &str, limit: usize) -> Result<Vec<Match>> {
        let query = tokens(text, false)
            .split_whitespace()
            .take(64)
            .map(|term| format!("\"{term}\""))
            .collect::<Vec<_>>()
            .join(" OR ");
        if query.is_empty() {
            return Ok(vec![]);
        }
        let mut hits = HashMap::new();
        let mut stmt = self.db.prepare(
            "SELECT rowid,rank FROM temp.recall WHERE recall MATCH ? ORDER BY rank,rowid LIMIT ?",
        )?;
        for (channel, name) in ["identifiers", "themes"].iter().enumerate() {
            let mut rows = stmt.query(params![format!("{name} : ({query})"), limit as i64])?;
            let mut rank = 0;
            while let Some(row) = rows.next()? {
                let seq = row.get(0)?;
                let hit = hits.entry(seq).or_insert(Match {
                    seq,
                    score: 0.,
                    bm25: [None; 2],
                });
                rank += 1;
                hit.bm25[channel] = Some(row.get(1)?);
                hit.score += 1. / (60 + rank) as f64;
            }
        }
        let mut hits: Vec<_> = hits.into_values().collect();
        hits.sort_unstable_by(|a, b| b.score.total_cmp(&a.score).then(a.seq.cmp(&b.seq)));
        hits.truncate(limit);
        Ok(hits)
    }
}
