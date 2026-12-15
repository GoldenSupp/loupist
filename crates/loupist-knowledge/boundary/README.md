# Local knowledge setup boundary

This standalone Rust library depends on the adjacent `loupist-knowledge` store. It has no listener, subprocess, path selection or registration. Supply one host-owned store and a trusted `Host` implementation to `Boundary::new`. The host serializes operations on the owning profile and rechecks any delayed delivery.

## Host responsibilities

- Resolve authenticated host, project or standalone bot, workspace, viewer, session, caller and actor afresh in `Host::authorize`. Refuse stale membership or an unauthorized operation. Map external workspace keys to stable store-compatible IDs. Keep the same viewer, owner, workspace and session for agent staging and user review.
- Open the store in the owning host's private profile. Synchronize scope grants, route bindings, permitted captures, revocations and deletions through trusted administration. The boundary never grants access. The store rechecks grants inside each operation.
- `Host::resolve` runs only at stage. Verify the vault and both immutable references in that context. Return a stable, complete permitted document with all required evidence pins, or `None`. A blank mapping is rejected. Off requires an explicit resolved choice.
- The draft ID binds the stage input but cannot recover the references or detect a later store edit. Isolate setup drafts from other writers or verify their revision and content on resume. For independent ACLs, durably associate the principal, stage input and resolution with the draft revision, application ID and committed revision. Check these mappings in `authorize`, including on replay, receipt and inspect. Decline staging if this cannot be guaranteed.
- On `Access::Confirm`, require a real user decision for the precise displayed review and application request in the current authenticated context. Keep this operation outside tool dispatch. Never infer approval from a request ID, a hash or an actor alone.

## Calls

`call_json` accepts a strict JSON object up to 4096 bytes with `version: 1` and `action`. The typed equivalent is `call(Request)`. Serialize the returned `Reply` or the safe `Failure` separately. Bind replies to their originating request. Do not log protected results.

| Action  | Additional request fields                   | Successful reply                                                                                           |
| ------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| inspect | None                                        | Revision and available, restricted or unsupported state. A new scope has revision zero and blank settings. |
| stage   | requestId, vaultId, base, worldRef, lensRef | draftId                                                                                                    |
| draft   | draftId                                     | Private draft or null                                                                                      |
| preview | draftId                                     | Draft, before state and opaque previewHash                                                                 |
| apply   | requestId, draftId, base, previewHash       | Committed receipt                                                                                          |
| receipt | requestId                                   | Original principal's receipt or null                                                                       |

Keep the issued `Review` on the host and display its serialized form with the authenticated scope. After an explicit decision, call `Boundary::confirm` with that object and a fresh application request ID. This only records the confirmation. Submit the returned `Apply` unchanged via `Request::Apply`.

When the reviewed state or head has changed, apply retires the matching pending approval before returning stale or conflict. It leaves the draft in place and writes no revision or receipt. Discard the old decision and obtain a fresh review and explicit approval. The preview hash can recur when visibility returns. The host must never resubmit an old decision to `confirm`.

Retry an uncertain apply with the identical request. An earlier receipt is historical, even after a newer revision turns settings off. A repeated stage can return an already consumed draft ID. Never activate from a receipt. Read the current head and deduplicate any host invalidation by owning scope and revision. This boundary performs no activation or enrichment.
