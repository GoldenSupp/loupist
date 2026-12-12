# Investment views

Open Investing under the active project or standalone bot. Setup can start from the focused structured conversation, from a selected open conversation in the same workspace, or directly. No knowledge view is enabled initially. Previewing a chat request and appending it to an existing unsent draft are separate steps. The user brings any suggested definition back to the form and reviews the change before applying it.

## State boundaries

- A viewer, execution host and project or bot own the applied definition history and watchlist in one renderer. A folder or repository without a project uses its own identity. A workspace and its instance isolate pinned definitions, input and session drafts. Direct edits have a separate draft.
- Watchlist search uses only the local OpenFIGI catalog. Selecting a candidate keeps the user's original fields. Adding a row always creates a new row ID. The candidate conveys no ownership or trading venue. Only the public reference enters the chat preview, and appending it requires a separate action.
- Normal workspace tabs carry the investment view identity. Reloading the renderer loses investment content. Existing Orca chat drafts follow Orca's own lifetime after explicit append.
- Applying a preview checks the draft and base revision. Only reviewed definitions become visible to sibling workspaces. Disabling a view retains the prior definition. Chat questions, excerpts, references and portfolio statements stay private to the draft.
- A local citation identifies a definition and revision. External references require a matching live session grant. Aborting it drops affected references and pending reviews while preserving authored text. No service currently supplies these grants.

## Integration dependencies

### #132

The storage interface needs to resolve authorized owner and workspace identities, list available sources, return revisioned definitions and exact citation excerpts, and conditionally apply a reviewed change against its base revision. Each citation needs stable source and object identities, display labels, revision, location and excerpt. Reject stale writes and require another preview. Scope private drafts separately. Never infer ownership from labels. The current window-local version numbers and manually entered asset names have no external authority.

### #165

The session host needs to supply permission-filtered capabilities, revocable source grants and proposals for a specific viewer, execution host, owner, workspace instance and conversation. Revalidate the destination at use time. Invalidate outstanding approvals and revoke access on disconnection, retargeting, permission loss or session disposal. A proposal can populate a draft only after its identity and revision are checked. Applying configuration and sending chat remain separate user actions.

### Obsidian (#176)

Offer only explicitly authorized routes from that session. A trusted control must confirm the selected connection. Any creation requires a separate confirmation showing the exact destination and full content. Discard a stale preview and require another confirmation if the route, session, revision or content changes. Agent text cannot confer consent. Until the trusted host and approval interface are available, investment setup exposes no vault discovery, connection, reading or writing actions.
