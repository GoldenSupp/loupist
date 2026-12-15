use loupist_knowledge::{
    Actor, Apply, Context, Definition, Document, Field, FieldKind, ObjectRef, Owner, Scope,
    Selection, Settings, Store,
};
use loupist_knowledge_boundary::{Access, Boundary, Failure, Host, Reply, Request, Review, Stage};
use serde_json::{json, Value};
use tempfile::TempDir;

struct Local {
    ctx: Context,
    document: Document,
    decision: Option<Apply>,
    connected: bool,
}

impl Host for Local {
    fn authorize(&self, access: Access<'_>) -> Option<Context> {
        if !self.connected {
            return None;
        }
        if let Access::Confirm(input) = access {
            let decision = self.decision.as_ref()?;
            if decision.preview_hash != input.preview_hash
                || decision.request_id != input.request_id
                || decision.base != input.base
                || decision.draft_id != input.draft_id
            {
                return None;
            }
        }
        Some(self.ctx.clone())
    }

    fn resolve(&self, ctx: &Context, stage: &Stage) -> Option<Document> {
        if !matches!(&ctx.scope.owner, Owner::Project(key) if key=="p") || stage.vault_id != "v" {
            return None;
        }
        match (stage.world_ref.as_str(), stage.lens_ref.as_str()) {
            ("a" | "alias", "b") => Some(self.document.clone()),
            ("off", "off") => Some(Document {
                settings: Settings::Off,
                pins: vec![],
            }),
            _ => None,
        }
    }
}

fn open(dir: &TempDir) -> Store {
    Store::open(dir.path().join("test.db")).unwrap()
}

fn fixture() -> (TempDir, Store, Local) {
    let dir = tempfile::tempdir().unwrap();
    let mut store = open(&dir);
    let ctx = Context {
        scope: Scope {
            host_id: "local".into(),
            owner: Owner::Project("p".into()),
        },
        workspace_id: "tree".into(),
        viewer_id: "viewer".into(),
        session_id: "session".into(),
        caller_key: "ui".into(),
        actor: Actor::User,
    };
    store.set_access(&ctx.scope, "viewer", true).unwrap();
    let document = Document {
        settings: Settings::Fields(Definition {
            version: 1,
            fields: vec![Field {
                id: "count".into(),
                label: "수량".into(),
                kind: FieldKind::Integer,
            }],
            view: None,
            operations: vec![],
        }),
        pins: vec![],
    };
    (
        dir,
        store,
        Local {
            ctx,
            document,
            decision: None,
            connected: true,
        },
    )
}

fn call(store: &mut Store, host: &Local, request: Value) -> Result<Value, Failure> {
    let reply = Boundary::new(store, host).call_json(&serde_json::to_vec(&request).unwrap())?;
    Ok(serde_json::to_value(reply).unwrap())
}

fn inspect(store: &mut Store, host: &Local) -> Result<Value, Failure> {
    call(store, host, json!({"action":"inspect","version":1}))
}

fn stage(request_id: &str, base: i64) -> Value {
    json!({"action":"stage","version":1,"requestId":request_id,"vaultId":"v","base":base,
        "worldRef":"a","lensRef":"b"})
}

fn review(store: &mut Store, host: &Local, draft: &Value) -> Box<Review> {
    let request = json!({"action":"preview","version":1,"draftId":draft["draftId"]});
    let reply = Boundary::new(store, host)
        .call_json(&serde_json::to_vec(&request).unwrap())
        .unwrap();
    let Reply::Preview(result) = reply else {
        panic!("expected review")
    };
    result
}

fn application(review: &Review, request_id: &str) -> Apply {
    let shown = serde_json::to_value(review).unwrap();
    Apply {
        version: 1,
        request_id: request_id.into(),
        draft_id: shown["draft"]["draftId"].as_str().unwrap().into(),
        base: shown["draft"]["base"].as_i64().unwrap(),
        preview_hash: shown["previewHash"].as_str().unwrap().into(),
    }
}

fn confirm(store: &mut Store, host: &mut Local, review: &Review, key: &str) -> Apply {
    host.decision = Some(application(review, key));
    let result = Boundary::new(store, host).confirm(review, key);
    host.decision = None;
    result.unwrap()
}

fn apply(store: &mut Store, host: &Local, input: &Apply) -> Result<Value, Failure> {
    let mut raw = serde_json::to_value(input).unwrap();
    raw["action"] = json!("apply");
    call(store, host, raw)
}

#[test]
fn stage_and_confirm_survive_restart_and_replay_never_reactivates_an_old_configuration() {
    let (dir, mut store, mut host) = fixture();
    let blank = json!({"revision":0,"state":{"available":{"settings":"blank","pins":[]}}});
    assert_eq!(inspect(&mut store, &host).unwrap(), blank);
    host.ctx.actor = Actor::Agent;
    host.ctx.caller_key = "agent".into();
    let draft = call(&mut store, &host, stage("first", 0)).unwrap();
    assert_eq!(draft.as_object().unwrap().len(), 1);
    assert!(draft["draftId"].is_string());
    assert_eq!(call(&mut store, &host, stage("first", 0)).unwrap(), draft);
    let mut changed = stage("first", 0);
    changed["worldRef"] = json!("alias");
    assert_eq!(call(&mut store, &host, changed), Err(Failure::Conflict));
    let agent_review = review(&mut store, &host, &draft);
    let pending = application(&agent_review, "publish");
    assert_eq!(apply(&mut store, &host, &pending), Err(Failure::Denied));
    host.decision = Some(pending.clone());
    assert!(matches!(
        Boundary::new(&mut store, &host).confirm(&agent_review, "publish"),
        Err(Failure::Denied)
    ));
    host.decision = None;
    host.ctx.actor = Actor::User;
    host.ctx.caller_key = "ui".into();
    drop(store);
    let mut store = open(&dir);
    let get = json!({"action":"draft","version":1,"draftId":draft["draftId"]});
    let resumed = call(&mut store, &host, get.clone()).unwrap();
    assert_eq!(resumed["revision"], 1);
    let displayed = review(&mut store, &host, &draft);
    let shown = serde_json::to_value(&displayed).unwrap();
    assert_eq!(shown["before"], blank);
    assert_eq!(shown["draft"], resumed);
    assert_eq!(
        apply(&mut store, &host, &pending),
        Err(Failure::Unconfirmed)
    );
    assert!(matches!(
        Boundary::new(&mut store, &host).confirm(&displayed, "publish"),
        Err(Failure::Denied)
    ));
    let approved = confirm(&mut store, &mut host, &displayed, "publish");
    assert_eq!(inspect(&mut store, &host).unwrap(), blank);
    let mut forged = serde_json::to_value(&approved).unwrap();
    forged["action"] = json!("apply");
    forged["confirmed"] = json!(true);
    assert_eq!(call(&mut store, &host, forged), Err(Failure::Invalid));
    let mut tampered = approved.clone();
    tampered.preview_hash = "0".repeat(64);
    assert_eq!(apply(&mut store, &host, &tampered), Err(Failure::Stale));
    let mut different = approved.clone();
    different.request_id = "other".into();
    assert_eq!(
        apply(&mut store, &host, &different),
        Err(Failure::Unconfirmed)
    );
    drop(store);
    let mut store = open(&dir);
    let receipt = apply(&mut store, &host, &approved).unwrap();
    assert_eq!(receipt["revision"], 1);
    assert_eq!(
        inspect(&mut store, &host).unwrap()["state"]["available"]["settings"]["fields"]["fields"]
            [0]["label"],
        "수량"
    );
    let mut off = stage("off", 1);
    off["worldRef"] = json!("off");
    off["lensRef"] = json!("off");
    let next = call(&mut store, &host, off).unwrap();
    let off_review = review(&mut store, &host, &next);
    let turn_off = confirm(&mut store, &mut host, &off_review, "disable");
    assert_eq!(apply(&mut store, &host, &turn_off).unwrap()["revision"], 2);
    drop(store);
    let mut store = open(&dir);
    assert_eq!(apply(&mut store, &host, &approved).unwrap(), receipt);
    assert_eq!(apply(&mut store, &host, &tampered), Err(Failure::Conflict));
    assert_eq!(
        call(
            &mut store,
            &host,
            json!({"action":"receipt","version":1,"requestId":"publish"})
        )
        .unwrap(),
        receipt
    );
    host.ctx.actor = Actor::Agent;
    host.ctx.caller_key = "agent".into();
    assert_eq!(call(&mut store, &host, stage("first", 0)).unwrap(), draft);
    assert_eq!(call(&mut store, &host, get).unwrap(), Value::Null);
    assert_eq!(
        inspect(&mut store, &host).unwrap(),
        json!({"revision":2,"state":{"available":{"settings":"off","pins":[]}}})
    );
}

#[test]
fn scope_comes_only_from_live_host_and_never_from_input_or_a_vault_reference() {
    let (_dir, mut store, mut host) = fixture();
    for name in [
        "actor",
        "viewerId",
        "workspaceId",
        "hostId",
        "projectId",
        "sessionId",
        "callerKey",
        "approved",
        "grants",
        "scope",
        "grantEpoch",
        "pins",
        "path",
    ] {
        let mut forged = stage("stage", 0);
        forged[name] = json!("admin");
        assert_eq!(call(&mut store, &host, forged), Err(Failure::Invalid));
    }
    for raw in [
        r#"{"version":1,"action":"confirm"}"#,
        r#"{"version":1,"action":"inspect","version":1}"#,
        r#"{"action":"inspect","version":1,"viewerId":"x"}"#,
    ] {
        assert!(matches!(
            Boundary::new(&mut store, &host).call_json(raw.as_bytes()),
            Err(Failure::Invalid)
        ));
    }
    assert!(matches!(
        Boundary::new(&mut store, &host).call_json(&[b' '; 4097]),
        Err(Failure::Invalid)
    ));
    let mut incorrect = stage("stage", 0);
    incorrect["vaultId"] = json!("other");
    assert_eq!(call(&mut store, &host, incorrect), Err(Failure::Denied));
    let mut unresolved = stage("stage", 0);
    unresolved["lensRef"] = json!("missing");
    assert_eq!(call(&mut store, &host, unresolved), Err(Failure::Denied));
    assert_eq!(
        call(&mut store, &host, stage("stage", 9_007_199_254_740_992)),
        Err(Failure::Invalid)
    );
    let draft = call(&mut store, &host, stage("stage", 0)).unwrap();
    let original = review(&mut store, &host, &draft);
    let approved = confirm(&mut store, &mut host, &original, "approve");
    let get = json!({"action":"draft","version":1,"draftId":draft["draftId"]});
    host.ctx.session_id = "other".into();
    assert_eq!(call(&mut store, &host, get.clone()).unwrap(), Value::Null);
    assert_eq!(apply(&mut store, &host, &approved), Err(Failure::Missing));
    host.ctx.session_id = "session".into();
    host.ctx.scope.owner = Owner::StandaloneBot("p".into());
    assert_eq!(inspect(&mut store, &host), Err(Failure::Denied));
    store.set_access(&host.ctx.scope, "viewer", true).unwrap();
    assert_eq!(inspect(&mut store, &host).unwrap()["revision"], 0);
    assert_eq!(call(&mut store, &host, get).unwrap(), Value::Null);
    assert_eq!(apply(&mut store, &host, &approved), Err(Failure::Missing));
    assert_eq!(call(&mut store, &host, stage("x", 0)), Err(Failure::Denied));
    host.ctx.scope.owner = Owner::Project("p".into());
    store.set_access(&host.ctx.scope, "viewer", false).unwrap();
    assert_eq!(apply(&mut store, &host, &approved), Err(Failure::Denied));
    store.set_access(&host.ctx.scope, "viewer", true).unwrap();
    assert_eq!(apply(&mut store, &host, &approved), Err(Failure::Denied));
    assert_eq!(inspect(&mut store, &host).unwrap()["revision"], 0);
}

#[test]
fn a_competing_commit_invalidates_both_pending_confirmation_and_old_review() {
    let (dir, mut store, mut host) = fixture();
    let first = call(&mut store, &host, stage("first", 0)).unwrap();
    let old = review(&mut store, &host, &first);
    let approved = confirm(&mut store, &mut host, &old, "a");
    host.ctx.workspace_id = "sibling".into();
    let mut sibling = open(&dir);
    let second = call(&mut sibling, &host, stage("second", 0)).unwrap();
    let current = review(&mut sibling, &host, &second);
    let next = confirm(&mut sibling, &mut host, &current, "b");
    assert_eq!(apply(&mut sibling, &host, &next).unwrap()["revision"], 1);
    host.ctx.workspace_id = "tree".into();
    assert_eq!(apply(&mut store, &host, &approved), Err(Failure::Conflict));
    host.decision = Some(application(&old, "a"));
    assert!(matches!(
        Boundary::new(&mut store, &host).confirm(&old, "a"),
        Err(Failure::Conflict)
    ));
    assert_eq!(
        call(&mut store, &host, stage("rejected", 0)),
        Err(Failure::Conflict)
    );
    assert_eq!(inspect(&mut store, &host).unwrap()["revision"], 1);
}

#[test]
fn hidden_grants_are_rechecked_on_preview_publication_and_receipt_replay() {
    let (_dir, mut store, mut host) = fixture();
    store
        .bind_route(&host.ctx.scope, "route", Some("source"))
        .unwrap();
    store
        .set_route_access(&host.ctx, "route", "source", true)
        .unwrap();
    let pin = store
        .capture(
            &host.ctx,
            "route",
            ObjectRef {
                source_id: "source".into(),
                object_id: "passage".into(),
                revision: "1".into(),
                representation: "original".into(),
            },
            b"example",
            Selection { start: 0, end: 7 },
        )
        .unwrap();
    host.document.pins.push(pin);
    let staged = call(&mut store, &host, stage("evidence", 0)).unwrap();
    let preview = review(&mut store, &host, &staged);
    let shown = serde_json::to_string(&preview).unwrap();
    assert!(
        !shown.contains("epoch") && !shown.contains("grantEpoch") && !shown.contains("binding")
    );
    let pending = confirm(&mut store, &mut host, &preview, "commit");
    store
        .set_route_access(&host.ctx, "route", "source", false)
        .unwrap();
    assert_eq!(apply(&mut store, &host, &pending), Err(Failure::Denied));
    assert!(matches!(
        Boundary::new(&mut store, &host).call(Request::Preview {
            version: 1,
            draft_id: pending.draft_id
        }),
        Err(Failure::Denied)
    ));
    assert_eq!(
        call(&mut store, &host, stage("evidence", 0)),
        Err(Failure::Denied)
    );
    assert_eq!(inspect(&mut store, &host).unwrap()["revision"], 0);
}

#[test]
fn replay_requires_both_live_host_permission_and_the_original_store_grant() {
    let (dir, mut store, mut host) = fixture();
    let draft = call(&mut store, &host, stage("first", 0)).unwrap();
    let issued = review(&mut store, &host, &draft);
    let input = confirm(&mut store, &mut host, &issued, "commit");
    apply(&mut store, &host, &input).unwrap();
    drop(store);
    let mut store = open(&dir);
    let receipt = json!({"action":"receipt","version":1,"requestId":"commit"});
    host.connected = false;
    assert_eq!(inspect(&mut store, &host), Err(Failure::Denied));
    assert_eq!(apply(&mut store, &host, &input), Err(Failure::Denied));
    assert_eq!(
        call(&mut store, &host, receipt.clone()),
        Err(Failure::Denied)
    );
    host.connected = true;
    store.set_access(&host.ctx.scope, "viewer", false).unwrap();
    store.set_access(&host.ctx.scope, "viewer", true).unwrap();
    assert_eq!(apply(&mut store, &host, &input), Err(Failure::Denied));
    assert_eq!(call(&mut store, &host, receipt), Err(Failure::Denied));
    assert_eq!(inspect(&mut store, &host).unwrap()["revision"], 1);
}
