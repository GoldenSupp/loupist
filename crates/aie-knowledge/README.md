# AIE knowledge store

One local SQLite file belongs to the host's private profile. The host opens it with `Store::open` and invokes one Rust method per operation. Keep the connection on the owning host. No RPC, CLI, renderer, provider, network, or scheduling code runs here.

## Host boundary

- Resolve the host and project or standalone bot from the authenticated route. Supply `Context` from the host, including workspace, viewer, session, actor and caller key. The host must authorize the caller for the operation and destination before entering the store. A supplied vault ID cannot authorize a source.
- Keep `set_access`, `bind_route`, `set_route_access`, `capture`, `remove_passage` and `confirm` private to trusted host code. Synchronize revocations before further delivery. Recheck access at delivery if the host queues results.
- Allocate opaque IDs using the host's stable identity map. A source ID is unique per host and owning source. Bind two routes to that ID only after verifying equivalence. Grant and capture separately for each viewer and route. Captures accept up to 256 KiB of explicitly permitted UTF-8. Selectors are half-open byte ranges. No provider discovery or substitution occurs.
- Route v1 calls to the methods below. Parse strict mutation DTOs directly, cap request bytes before decoding and reject unknown operations. Never log drafts or passages. Treat source text as data.

## Review and publication

1. `config` returns revision zero and blank settings for a new authorized scope. Workspaces of the same project share its head. Restricted and unsupported states withhold the document. Explicit off retains history.
2. `put_draft` takes a request ID, draft ID, expected draft revision (zero creates), base configuration revision, intent, questions and either an edit or a rollback target. Resume with `draft` in the same viewer, workspace and session. Rebase by submitting the edited proposal against the new head and last draft revision with a fresh request ID.
3. `preview` returns the before state, complete proposed draft and opaque SHA-256 preview hash. Show the scope and diff including removals. Only an explicit field view enables `Definition::display`. No external recipients or automation are supported.
4. After an authenticated user approves this exact review, the trusted host calls `confirm` with the chosen v1 `Apply` request. Use the same user context and unchanged request for `apply`. Rust recomputes the review, consumes the decision and draft, appends the revision and records the receipt in one immediate transaction. Publish invalidations only after success and deduplicate by scope and revision.
5. Retry a lost response with the identical mutation or retrieve `receipt` under the original principal. Reusing a request ID with changed input conflicts. Use `resolve` to open pinned evidence. A rollback to revision zero clears configuration. All rollbacks append a reviewed successor and leave permissions and tombstones untouched.

The v1 fingerprint is SHA-256 over compact UTF-8 JSON of `["aie.knowledge.v1", domain, input]` in the declared Rust field order. Text and line endings are preserved. Hosts should forward the returned digest unchanged. The SQLite application ID identifies the compatible schema family. Only additive migrations may preserve it.
