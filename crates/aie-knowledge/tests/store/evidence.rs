use super::*;

const ORIGINAL: &[u8] = "가나다\r\n".as_bytes();
const MIDDLE: Selection = Selection { start: 3, end: 6 };

fn object() -> ObjectRef {
    ObjectRef {
        source_id: "source".into(),
        object_id: "note".into(),
        revision: "v1".into(),
        representation: "original".into(),
    }
}

fn capture(store: &mut Store, user: &Context, route: &str) -> Pin {
    store
        .bind_route(&user.scope, route, Some("source"))
        .unwrap();
    store.set_route_access(user, route, "source", true).unwrap();
    store
        .capture(user, route, object(), ORIGINAL, MIDDLE)
        .unwrap()
}

#[test]
fn stale_approval_stays_retired_when_the_same_restricted_review_returns() {
    let (dir, mut store, user) = fixture();
    let pin = capture(&mut store, &user, "local");
    publish(&mut store, &user, &put("first", 0, edit("One", vec![pin])));
    let restrict = |store: &mut Store| {
        store
            .set_route_access(&user, "local", "source", false)
            .unwrap();
    };
    restrict(&mut store);
    let off = Proposal::Edit(Document {
        settings: Settings::Off,
        pins: vec![],
    });
    store.put_draft(&user, &put("off", 1, off)).unwrap();
    let pending = review(&mut store, &user, "off");
    store.confirm(&user, &pending).unwrap();

    capture(&mut store, &user, "local");
    assert_eq!(store.apply(&user, &pending), Err(Error::ReviewConflict));
    restrict(&mut store);
    drop(store);

    let mut store = reopen(&dir);
    assert_eq!(store.apply(&user, &pending), Err(Error::Unconfirmed));
    assert_eq!(store.config(&user).unwrap().revision, 1);
    assert_eq!(store.receipt(&user, &pending.request_id).unwrap(), None);
    let mut fresh = review(&mut store, &user, "off");
    fresh.request_id = "fresh".into();
    store.confirm(&user, &fresh).unwrap();
    assert_eq!(store.apply(&user, &fresh).unwrap().revision, 2);
}

#[test]
fn owner_deletion_fences_late_captures_before_and_after_first_delivery() {
    let (dir, mut store, user) = fixture();
    store
        .bind_route(&user.scope, "local", Some("source"))
        .unwrap();
    store
        .set_route_access(&user, "local", "source", true)
        .unwrap();
    store.remove_passage("local", &object()).unwrap();
    drop(store);

    let mut store = reopen(&dir);
    assert_eq!(
        store.capture(&user, "local", object(), ORIGINAL, MIDDLE),
        Err(Error::Unavailable)
    );
    let next = ObjectRef {
        revision: "v2".into(),
        ..object()
    };
    let pin = store
        .capture(&user, "local", next.clone(), ORIGINAL, MIDDLE)
        .unwrap();
    assert_eq!(store.resolve(&user, &pin).unwrap(), "나");
    store.remove_passage("local", &next).unwrap();
    store.remove_passage("local", &next).unwrap();
    drop(store);

    let mut store = reopen(&dir);
    assert_eq!(store.resolve(&user, &pin), Err(Error::Unavailable));
    assert_eq!(
        store.capture(&user, "local", next, ORIGINAL, MIDDLE),
        Err(Error::Unavailable)
    );
}

#[test]
fn shared_head_uses_the_readers_current_acquisition_without_reviving_private_pins() {
    let (dir, mut store, alice) = fixture();
    let bob = Context {
        viewer_id: "bob".into(),
        ..alice.clone()
    };
    store.set_access(&bob.scope, "bob", true).unwrap();
    let author = capture(&mut store, &alice, "local");
    store
        .set_route_access(&bob, "local", "source", false)
        .unwrap();
    let reader = capture(&mut store, &bob, "local");
    assert_eq!((author.grant_epoch, reader.grant_epoch), (1, 2));
    publish(
        &mut store,
        &alice,
        &put("first", 0, edit("One", vec![author.clone()])),
    );
    let expected = |label: &str, pin: &Pin| {
        State::Available(Document {
            settings: Settings::Fields(definition(label)),
            pins: vec![pin.clone()],
        })
    };
    assert_eq!(store.config(&bob).unwrap().state, expected("One", &reader));
    let persisted: String = sql(&dir)
        .query_row("SELECT document FROM config WHERE revision=1", [], |row| {
            row.get(0)
        })
        .unwrap();
    let stored: Document = serde_json::from_str(&persisted).unwrap();
    assert_eq!(stored.pins, std::slice::from_ref(&author));
    assert_eq!(
        store.config(&alice).unwrap().state,
        expected("One", &author)
    );
    store
        .set_route_access(&alice, "local", "source", false)
        .unwrap();
    assert_eq!(store.config(&alice).unwrap().state, State::Restricted);
    assert_eq!(store.config(&bob).unwrap().state, expected("One", &reader));
    let renewed = capture(&mut store, &alice, "local");
    publish(
        &mut store,
        &alice,
        &put("second", 1, edit("Two", vec![renewed])),
    );
    drop(store);

    let mut store = reopen(&dir);
    assert_eq!(
        store.config(&bob).unwrap(),
        Config {
            revision: 2,
            state: expected("Two", &reader)
        }
    );
    assert_eq!(store.resolve(&bob, &reader).unwrap(), "나");
    store
        .put_draft(&bob, &put("pending", 2, Proposal::Rollback { revision: 1 }))
        .unwrap();
    let restored = store.preview(&bob, "pending").unwrap().draft;
    assert_eq!(
        State::Available(restored.document),
        expected("One", &reader)
    );
    let pending = review(&mut store, &bob, "pending");
    store.confirm(&bob, &pending).unwrap();
    capture(&mut store, &bob, "other");
    store
        .set_route_access(&bob, "local", "source", false)
        .unwrap();
    assert_eq!(store.config(&bob).unwrap().state, State::Restricted);
    store
        .set_route_access(&bob, "local", "source", true)
        .unwrap();
    assert_eq!(store.config(&bob).unwrap().state, State::Restricted);
    let fresh = capture(&mut store, &bob, "local");
    assert_eq!(store.config(&bob).unwrap().state, expected("Two", &fresh));
    assert_eq!(store.resolve(&bob, &reader), Err(Error::Denied));
    assert_eq!(store.receipt(&bob, "put-pending"), Err(Error::Denied));
    assert_eq!(store.apply(&bob, &pending), Err(Error::Denied));
    store.bind_route(&bob.scope, "local", None).unwrap();
    capture(&mut store, &bob, "local");
    assert_eq!(store.config(&bob).unwrap().state, State::Restricted);
}

#[test]
fn typed_label_edit_keeps_original_utf8_pin_across_restart() {
    let (dir, mut store, user) = fixture();
    let pin = capture(&mut store, &user, "local");
    assert_eq!(
        pin.digest,
        "f7b8c6662884d5a429598d86346cb28a31ed9c721a2e775ba77846b31e3825ab"
    );
    assert_eq!(
        pin.selected_digest,
        "1098bbe54520ab2a367cb44888f829c7bb843cf525e6721b99f022c9953abd4d"
    );
    publish(
        &mut store,
        &user,
        &put("initial", 0, edit("個", vec![pin.clone()])),
    );
    let mut newer = object();
    newer.revision = "v2".into();
    store
        .capture(&user, "local", newer, "새자료".as_bytes(), MIDDLE)
        .unwrap();
    publish(
        &mut store,
        &user,
        &put("label", 1, edit("수량", vec![pin.clone()])),
    );
    drop(store);
    let mut store = reopen(&dir);
    let State::Available(Document {
        settings: Settings::Fields(def),
        pins,
    }) = store.config(&user).unwrap().state
    else {
        panic!()
    };
    assert_eq!(
        def.display(json!(3)).unwrap(),
        DisplayValue {
            field_id: "tiles",
            label: "수량",
            value: json!(3)
        }
    );
    for value in [
        json!("3"),
        json!(3.25),
        json!(true),
        json!(9007199254740992_i64),
    ] {
        assert_eq!(def.display(value), Err(Error::Invalid));
    }
    assert_eq!(pins, std::slice::from_ref(&pin));
    assert_eq!(store.resolve(&user, &pins[0]).unwrap(), "나");
    for selection in [
        Selection { start: 4, end: 6 },
        Selection { start: 3, end: 3 },
        Selection { start: 0, end: 12 },
    ] {
        assert_eq!(
            store.resolve(
                &user,
                &Pin {
                    selection,
                    ..pin.clone()
                }
            ),
            Err(Error::Invalid)
        );
    }
    let mut altered = pin.clone();
    altered.selection = Selection { start: 0, end: 3 };
    assert_eq!(store.resolve(&user, &altered), Err(Error::Unavailable));
    altered = pin.clone();
    altered.object.representation = "rendered".into();
    assert_eq!(store.resolve(&user, &altered), Err(Error::Unavailable));
    altered = pin.clone();
    altered.digest = "a".repeat(64);
    assert_eq!(store.resolve(&user, &altered), Err(Error::Unavailable));
    sql(&dir)
        .execute(
            "UPDATE passage SET payload=? WHERE digest=?",
            rusqlite::params!["다나다\r\n".as_bytes(), pin.digest],
        )
        .unwrap();
    assert_eq!(store.resolve(&user, &pin), Err(Error::Unavailable));
}

#[test]
fn identity_is_shared_only_by_verified_source_and_each_route_needs_its_own_acquisition() {
    let (dir, mut store, user) = fixture();
    let local = capture(&mut store, &user, "local");
    store
        .bind_route(&user.scope, "mcp", Some("source"))
        .unwrap();
    assert_eq!(
        store.capture(&user, "mcp", object(), ORIGINAL, MIDDLE),
        Err(Error::Denied)
    );
    store
        .set_route_access(&user, "mcp", "source", true)
        .unwrap();
    assert_eq!(
        store.capture(&user, "mcp", object(), "가나다\n".as_bytes(), MIDDLE),
        Err(Error::Divergent)
    );
    let other = capture(&mut store, &user, "mcp");
    assert_eq!(capture(&mut store, &user, "local"), local);
    let counts: (i64, i64) = sql(&dir)
        .query_row(
            "SELECT (SELECT count(*) FROM passage),(SELECT count(*) FROM acquisition)",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap();
    assert_eq!(counts, (1, 2));
    let peer = Context {
        viewer_id: "peer".into(),
        ..user.clone()
    };
    store.set_access(&peer.scope, "peer", true).unwrap();
    assert_eq!(store.resolve(&peer, &local), Err(Error::Denied));
    store
        .set_route_access(&peer, "local", "source", true)
        .unwrap();
    assert_eq!(store.resolve(&peer, &local), Err(Error::Unavailable));
    let mut twin = user.clone();
    twin.scope.owner = Owner::StandaloneBot("p".into());
    store.set_access(&twin.scope, "alice", true).unwrap();
    let twin_pin = capture(&mut store, &twin, "local");
    assert_eq!(store.resolve(&twin, &local), Err(Error::Denied));
    store.bind_route(&user.scope, "local", None).unwrap();
    assert_eq!(store.resolve(&user, &local), Err(Error::Denied));
    assert_eq!(store.resolve(&user, &other).unwrap(), "나");
    assert_eq!(store.resolve(&twin, &twin_pin).unwrap(), "나");
    store
        .bind_route(&user.scope, "local", Some("source"))
        .unwrap();
    assert_eq!(store.resolve(&user, &local), Err(Error::Denied));
    let renewed = capture(&mut store, &user, "local");
    assert_ne!(renewed, local);
    assert_eq!(store.resolve(&user, &local), Err(Error::Denied));
    let different = ObjectRef {
        source_id: "second".into(),
        ..object()
    };
    store
        .bind_route(&user.scope, "alt", Some("second"))
        .unwrap();
    store
        .set_route_access(&user, "alt", "second", true)
        .unwrap();
    let independent = store
        .capture(&user, "alt", different, ORIGINAL, MIDDLE)
        .unwrap();
    store.remove_passage("local", &object()).unwrap();
    for pin in [&other, &renewed, &twin_pin] {
        assert_eq!(
            store.resolve(if pin == &twin_pin { &twin } else { &user }, pin),
            Err(Error::Unavailable)
        );
    }
    assert_eq!(store.resolve(&user, &independent).unwrap(), "나");
    assert_eq!(
        store.capture(&user, "mcp", object(), ORIGINAL, MIDDLE),
        Err(Error::Unavailable)
    );
}

#[test]
fn revocation_blocks_derived_reads_receipts_and_pending_publication_without_route_fallback() {
    let (_dir, mut store, user) = fixture();
    let pin = capture(&mut store, &user, "local");
    let other = capture(&mut store, &user, "mcp");
    let committed = publish(
        &mut store,
        &user,
        &put("one", 0, edit("公房", vec![pin.clone()])),
    );
    store
        .put_draft(&user, &put("two", 1, edit("수량", vec![pin.clone()])))
        .unwrap();
    let pending = review(&mut store, &user, "two");
    store.confirm(&user, &pending).unwrap();
    store
        .set_route_access(&user, "local", "source", false)
        .unwrap();
    assert_eq!(store.resolve(&user, &other).unwrap(), "나");
    assert_eq!(store.resolve(&user, &pin), Err(Error::Denied));
    assert_eq!(store.config(&user).unwrap().state, State::Restricted);
    assert_eq!(store.draft(&user, "two"), Err(Error::Denied));
    assert_eq!(store.preview(&user, "two"), Err(Error::Denied));
    assert_eq!(store.receipt(&user, "put-two"), Err(Error::Denied));
    assert_eq!(store.apply(&user, &committed), Err(Error::Denied));
    assert_eq!(store.apply(&user, &pending), Err(Error::Denied));
    store
        .set_route_access(&user, "local", "source", true)
        .unwrap();
    assert_eq!(store.apply(&user, &pending), Err(Error::Denied));
    publish(
        &mut store,
        &user,
        &put("blank", 1, Proposal::Rollback { revision: 0 }),
    );
    let restore = put("undo", 2, Proposal::Rollback { revision: 1 });
    assert_eq!(store.put_draft(&user, &restore), Err(Error::Denied));
    capture(&mut store, &user, "local");
    assert_eq!(store.put_draft(&user, &restore), Err(Error::Denied));
    assert_eq!(store.config(&user).unwrap().revision, 2);
}

#[test]
fn removal_cannot_be_undone_by_configuration_rollback_and_scope_epochs_invalidate_decisions() {
    let (dir, mut store, user) = fixture();
    let pin = capture(&mut store, &user, "local");
    publish(
        &mut store,
        &user,
        &put("one", 0, edit("count", vec![pin.clone()])),
    );
    store.remove_passage("local", &pin.object).unwrap();
    drop(store);
    let mut store = reopen(&dir);
    assert_eq!(store.resolve(&user, &pin), Err(Error::Unavailable));
    assert_eq!(store.config(&user).unwrap().state, State::Restricted);
    publish(
        &mut store,
        &user,
        &put("clear", 1, Proposal::Rollback { revision: 0 }),
    );
    assert_eq!(
        store.put_draft(
            &user,
            &put("recover", 2, Proposal::Rollback { revision: 1 })
        ),
        Err(Error::Unavailable)
    );
    store
        .put_draft(&user, &put("d", 2, edit("label", vec![])))
        .unwrap();
    let decision = review(&mut store, &user, "d");
    store.confirm(&user, &decision).unwrap();
    store.set_access(&user.scope, "alice", false).unwrap();
    store.set_access(&user.scope, "alice", true).unwrap();
    assert_eq!(store.apply(&user, &decision), Err(Error::Denied));
    assert_eq!(store.config(&user).unwrap().revision, 2);
}
