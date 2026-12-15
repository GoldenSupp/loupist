use super::{digest, Context, Error, ObjectRef, Pin, Result, Selection, Session, Store, MAX_PINS};
use crate::{Actor, Document, Settings, State};
use rusqlite::{
    params,
    TransactionBehavior::{self, Deferred, Immediate},
};

#[cfg(test)]
mod tests;

const MAX_SOURCE: usize = 65536;

impl ObjectRef {
    pub fn author_route(&self, selection: Selection) -> Result<String> {
        for id in [&self.source_id, &self.object_id, &self.revision] {
            if id.len() != 64 || !id.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
                return Err(Error::Invalid);
            }
        }
        if self.representation != "text"
            || selection.start >= selection.end
            || selection.end as usize > MAX_SOURCE
        {
            return Err(Error::Invalid);
        }
        Ok(format!(
            "world.{}.{}.{}",
            self.source_id, selection.start, selection.end
        ))
    }
}

impl Store {
    /// Trusted local authoring only. The host revokes the lease before changing authority.
    pub fn author_head(&mut self, ctx: &Context, live: impl Fn() -> bool) -> Result<(i64, i64)> {
        self.author_transaction(ctx, Deferred, None, live, |_, head| Ok(head))
    }

    pub fn verify_author_pins(
        &mut self,
        ctx: &Context,
        expected: (i64, i64),
        pins: &[Pin],
        live: impl Fn() -> bool,
    ) -> Result<()> {
        if !(1..=MAX_PINS).contains(&pins.len()) {
            return Err(Error::Invalid);
        }
        self.author_transaction(ctx, Deferred, Some(expected), &live, |s, _| {
            for pin in pins {
                if !live() || pin.object.author_route(pin.selection)? != pin.route_id {
                    return Err(Error::Denied);
                }
                s.verify_author_pin(pin)?;
            }
            Ok(())
        })
    }

    pub fn capture_author(
        &mut self,
        ctx: &Context,
        expected: (i64, i64),
        object: ObjectRef,
        source: &str,
        selection: Selection,
        live: impl Fn() -> bool,
    ) -> Result<Pin> {
        self.capture_author_source(ctx, expected, object, (source, false), selection, live)
    }

    pub fn capture_author_source(
        &mut self,
        ctx: &Context,
        expected: (i64, i64),
        object: ObjectRef,
        (source, restricted): (&str, bool),
        selection: Selection,
        live: impl Fn() -> bool,
    ) -> Result<Pin> {
        let trust = if restricted {
            crate::belief::Trust::restricted()
        } else {
            crate::belief::Trust::paste()
        };
        self.author_transaction(ctx, Immediate, Some(expected), live, |s, _| {
            s.retain_author(object, source, selection, &trust)
        })
    }
}
impl Session<'_> {
    pub(crate) fn retain_author(
        &self,
        object: ObjectRef,
        source: &str,
        selection: Selection,
        trust: &crate::belief::Trust,
    ) -> Result<Pin> {
        let s = self;
        let ctx = s.ctx;
        let route = object.author_route(selection)?;
        if source.len() > MAX_SOURCE {
            return Err(Error::Invalid);
        }
        let selected = selection.select(source.as_bytes())?;
        let key = object.key(&ctx.scope.host_id)?;
        let prior: bool = s.db.query_row(
            "SELECT EXISTS(SELECT 1 FROM binding WHERE scope=? AND
                 (source=? OR route GLOB ?))",
            params![
                s.scope,
                object.source_id,
                format!("world.{}.*", object.source_id)
            ],
            |row| row.get(0),
        )?;
        let hash = digest(source.as_bytes());
        // An existing or detached route is evidence of a prior attempt, never permission to repair.
        if !prior {
            s.db.execute(
                "INSERT INTO binding (scope,route,generation,source) VALUES (?,?,1,?)",
                params![s.scope, route, object.source_id],
            )?;
            s.db.execute(
                "INSERT INTO route_access (scope,route,viewer,generation,scope_epoch,epoch,enabled)
                     VALUES (?,?,?,1,?,1,1)",
                params![s.scope, route, ctx.viewer_id, s.epoch],
            )?;
            if s.db.execute(
                    "INSERT INTO passage (object_key,digest,payload,origin_taint_json,authority_rank) VALUES (?,?,?,?,?)
                     ON CONFLICT(object_key) DO NOTHING",
                    params![key, hash, source.as_bytes(), crate::json(&trust.origins)?,trust.rank as u8],
                )? != 1 {
                    return Err(Error::Unavailable);
                }
            s.db.execute(
                "INSERT INTO acquisition (scope,route,viewer,epoch,object_key) VALUES (?,?,?,1,?)",
                params![s.scope, route, ctx.viewer_id, key],
            )?;
        }
        if &s.trust(&object)? != trust {
            return Err(Error::Denied);
        }
        let (binding, grant_epoch) = s.route(&route, &object.source_id)?;
        let pin = Pin {
            object,
            route_id: route,
            binding,
            grant_epoch,
            digest: hash,
            selection,
            selected_digest: digest(selected.as_bytes()),
        };
        s.verify_author_pin(&pin)?;
        Ok(pin)
    }
}
impl Store {
    pub(crate) fn author_transaction<T>(
        &mut self,
        ctx: &Context,
        mode: TransactionBehavior,
        expected: Option<(i64, i64)>,
        live: impl Fn() -> bool,
        action: impl FnOnce(&Session<'_>, (i64, i64)) -> Result<T>,
    ) -> Result<T> {
        if ctx.actor != Actor::User || !live() {
            return Err(Error::Denied);
        }
        self.transaction(ctx, mode, |s| {
            let config = s.current()?;
            if s.epoch <= 0
                || config.revision <= 0
                || !matches!(
                    config.state,
                    State::Available(Document {
                        settings: Settings::Fields(_),
                        ..
                    })
                )
                || !live()
            {
                return Err(Error::Denied);
            }
            let head = (s.epoch, config.revision);
            if expected.is_some_and(|value| value != head) {
                return Err(Error::HeadConflict);
            }
            let result = action(s, head)?;
            if !live() {
                return Err(Error::Denied);
            }
            Ok(result)
        })
    }
}

impl Session<'_> {
    pub(crate) fn verify_author_pin(&self, pin: &Pin) -> Result<()> {
        let original: bool = self.db.query_row(
            "SELECT EXISTS(SELECT 1 FROM binding b WHERE scope=? AND route=? AND generation=1 AND source=?
             AND (SELECT count(*) FROM route_access a WHERE a.scope=b.scope AND a.route=b.route)=1
             AND (SELECT count(*) FROM acquisition q WHERE q.scope=b.scope AND q.route=b.route)=1)",
            params![self.scope, pin.route_id, pin.object.source_id],
            |row| row.get(0),
        )?;
        if !original
            || pin.grant_epoch != 1
            || pin.object.author_route(pin.selection)? != pin.route_id
        {
            return Err(Error::Denied);
        }
        self.resolve(pin).map(|_| ())
    }
}
