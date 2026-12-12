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

## Optional identities and observations

Schema 2 adds empty tables. These operations work in blank and off scopes without enabling any definition, jobs or provider. Only a trusted host acting for a user may register a record. The host must establish authorship, permission to retain the full capture, the complete original record boundary and the user's intended operation before constructing `VerifiedOriginal`. The library checks the exact selected UTF-8 bytes and decodes one strict typed v1 JSON record. It cannot establish origin from shape or hashes. Keep excerpts, transformed data and ambiguous mappings as references outside this API.

- Allocate global asset IDs in the host's identity map as 32 lowercase hexadecimal digits. Keep allocation and reuse decisions off tool channels. `register_asset` binds an immutable identity digest to each host and ID. Every scope registers its own authorized original. A label or ticker never chooses an ID. `asset_candidates` returns authorized exact spelling matches in stable ID order, including multiple candidates. Timestamps filter identifier and listing validity. Register the issuer before its securities and securities before their listings. Security links preserve the supplied relation and underlying ID. Link paths are limited to eight edges.
- `review_identity` records a user-reviewed merge or split for a pair of the same kind. `identity_history` keeps both originals and the decisions accessible under current grants. No operation redirects IDs, coalesces evidence or modifies another scope.
- `record_observation` accepts a caller-selected stream and expected revision. Use zero for a new witness. A correction appends to the expected head, requires a new original, preserves all measurement dimensions and cannot move publication backward. Use separate streams for contrary witnesses. Exact retries return the existing revision. One selected record cannot count twice via another route or surrounding whitespace.
- Times are UTC microseconds since the Unix epoch. Validity and effective periods include the start and exclude the end. `observation_as_of` selects by effective instant and inclusive local recording cutoff. `observation_history` returns the authorized prefix through that cutoff. The store orders recording times strictly within a stream. Every contributing original and asset dependency must still resolve. A revoked or deleted correction blocks the affected result without falling back to an older reading.

An observation preserves decimal text and a fractional digit count. A leading minus is allowed. Exponents, JSON numeric amounts and mismatched scales are rejected. The limit is 128 digits. Supply `"nonMonetary"` or an explicit three-letter uppercase currency code. Units and dimensions carry no implicit conversions.

```json
{
  "version": 1,
  "measurement": {
    "assetId": "105b062aeb6142f2917d0824b082b094",
    "metric": "cost",
    "startUs": 100,
    "endUs": 200,
    "basis": "survey",
    "measurementScope": "main site",
    "unit": "per box",
    "denomination": { "currency": "EUR" }
  },
  "value": { "value": "10.5000", "scale": 4 },
  "complete": true
}
```
