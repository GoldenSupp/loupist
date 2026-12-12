use super::*;
use crate::{Apply, DraftPut, Owner, Proposal, Scope};
use rusqlite::Connection;
use std::cell::Cell;
use tempfile::TempDir;

const TEXT: &str = "A한글🙂Z";
const RANGE: Selection = Selection { start: 1, end: 11 };

fn object() -> ObjectRef {
    ObjectRef {
        source_id: "a".repeat(64),
        object_id: "b".repeat(64),
        revision: "c".repeat(64),
        representation: "text".into(),
    }
}

fn setup(store: &mut Store, ctx: &Context, base: i64, settings: Settings) {
    let draft = format!("draft{base}");
    store
        .put_draft(
            ctx,
            &DraftPut {
                version: 1,
                request_id: format!("stage{base}"),
                draft_id: draft.clone(),
                expected_revision: 0,
                base,
                intent: String::new(),
                questions: vec![],
                proposal: Proposal::Edit(Document {
                    settings,
                    pins: vec![],
                }),
            },
        )
        .unwrap();
    let apply = Apply {
        version: 1,
        request_id: format!("apply{base}"),
        base,
        preview_hash: store.preview(ctx, &draft).unwrap().preview_hash,
        draft_id: draft,
    };
    store.confirm(ctx, &apply).unwrap();
    store.apply(ctx, &apply).unwrap();
}

fn fixture() -> (TempDir, Store, Context) {
    let dir = tempfile::tempdir().unwrap();
    let mut store = Store::open(dir.path().join("author.db")).unwrap();
    let ctx = Context {
        scope: Scope {
            host_id: "local".into(),
            owner: Owner::Project("project".into()),
        },
        viewer_id: "user".into(),
        workspace_id: "ws".into(),
        session_id: "tab".into(),
        caller_key: "actor".into(),
        actor: Actor::User,
    };
    store.set_access(&ctx.scope, &ctx.viewer_id, true).unwrap();
    assert_eq!(store.author_head(&ctx, || true), Err(Error::Denied));
    let settings = serde_json::from_str(r#"{"fields":{"version":1,"fields":[{"id":"note","label":"Note","kind":"text"}],"view":null,"operations":[]}}"#).unwrap();
    setup(&mut store, &ctx, 0, settings);
    (dir, store, ctx)
}

fn counts(dir: &TempDir) -> [i64; 4] {
    let conn = Connection::open(dir.path().join("author.db")).unwrap();
    ["binding", "route_access", "passage", "acquisition"].map(|table| {
        conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0))
            .unwrap()
    })
}

fn capture(store: &mut Store, ctx: &Context) -> Result<Pin> {
    store.capture_author(ctx, (1, 1), object(), TEXT, RANGE, || true)
}

#[test]
fn revoked_at_commit_rolls_back_the_entire_capture() {
    let (dir, mut store, ctx) = fixture();
    let remaining = Cell::new(2u8);
    let result = store.capture_author(&ctx, (1, 1), object(), TEXT, RANGE, || {
        let n = remaining.get();
        remaining.set(n.saturating_sub(1));
        n != 0
    });
    assert_eq!(result, Err(Error::Denied));
    assert_eq!(counts(&dir), [0; 4]);
    store.remove_passage("local", &object()).unwrap();
    assert_eq!(capture(&mut store, &ctx), Err(Error::Unavailable));
    assert_eq!(counts(&dir), [0, 0, 1, 0]);
}

#[test]
fn only_the_original_acquisition_survives_reopen_and_retry() {
    let (dir, mut store, ctx) = fixture();
    let pin = capture(&mut store, &ctx).unwrap();
    assert_eq!(store.resolve(&ctx, &pin).unwrap(), "한글🙂");
    drop(store);
    let mut store = Store::open(dir.path().join("author.db")).unwrap();
    assert_eq!(capture(&mut store, &ctx).unwrap(), pin);
    assert!(store
        .capture_author(&ctx, (1, 1), object(), "B한글🙂Z", RANGE, || true)
        .is_err());
    assert!(store
        .capture_author(
            &ctx,
            (1, 1),
            object(),
            TEXT,
            Selection { start: 1, end: 7 },
            || true
        )
        .is_err());
    let changed = ObjectRef {
        revision: "d".repeat(64),
        ..object()
    };
    assert!(store
        .capture_author(&ctx, (1, 1), changed, TEXT, RANGE, || true)
        .is_err());
    let second = Context {
        viewer_id: "second".into(),
        ..ctx.clone()
    };
    store.set_access(&ctx.scope, "second", true).unwrap();
    assert!(capture(&mut store, &second).is_err());
    assert_eq!(counts(&dir), [1; 4]);
    store
        .set_route_access(&ctx, &pin.route_id, &pin.object.source_id, false)
        .unwrap();
    assert_eq!(capture(&mut store, &ctx), Err(Error::Denied));
    assert_eq!(store.resolve(&ctx, &pin), Err(Error::Denied));
    store
        .set_route_access(&ctx, &pin.route_id, &pin.object.source_id, true)
        .unwrap();
    assert_eq!(capture(&mut store, &ctx), Err(Error::Denied));
    assert_eq!(counts(&dir), [1; 4]);
}

#[test]
fn stale_pin_scope_config_and_non_scalar_offsets_are_rejected() {
    let (dir, mut store, ctx) = fixture();
    for (start, end) in [(0, 0), (2, 7), (1, 10), (1, 13), (7, 1)] {
        assert_eq!(
            store.capture_author(
                &ctx,
                (1, 1),
                object(),
                TEXT,
                Selection { start, end },
                || true
            ),
            Err(Error::Invalid)
        );
    }
    for expected in [(1, 2), (2, 1)] {
        assert_eq!(
            store.capture_author(&ctx, expected, object(), TEXT, RANGE, || true),
            Err(Error::HeadConflict)
        );
    }
    assert_eq!(counts(&dir), [0; 4]);
    let pin = capture(&mut store, &ctx).unwrap();
    let verify = |store: &mut Store, pin: &Pin| {
        store.verify_author_pins(&ctx, (1, 1), std::slice::from_ref(pin), || true)
    };
    verify(&mut store, &pin).unwrap();
    let mut stale = pin.clone();
    stale.selection.end = 7;
    stale.selected_digest = digest("한글".as_bytes());
    assert_eq!(verify(&mut store, &stale), Err(Error::Denied));
    store.remove_passage("local", &pin.object).unwrap();
    assert_eq!(verify(&mut store, &pin), Err(Error::Unavailable));
    setup(&mut store, &ctx, 1, Settings::Off);
    assert_eq!(store.author_head(&ctx, || true), Err(Error::Denied));
    assert_eq!(capture(&mut store, &ctx), Err(Error::Denied));
}
