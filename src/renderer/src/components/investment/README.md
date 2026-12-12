# Investment views

Open Investing under the active project or standalone bot. Setup can start from the focused structured conversation, from a selected open conversation in the same workspace, or directly. No knowledge view is enabled initially. Previewing a chat request and appending it to an existing unsent draft are separate steps. The user brings any suggested definition back to the form and reviews the change before applying it.

## State boundaries

- A viewer, execution host and project or bot own the applied definition history and watchlist in one renderer. A folder or repository without a project uses its own identity. A workspace and its instance isolate pinned definitions, input and session drafts. Direct edits have a separate draft.
- Watchlist search uses only the local OpenFIGI catalog. Selecting a candidate keeps the user's original fields. Adding a row always creates a new row ID. The candidate conveys no ownership or trading venue. Only the public reference enters the chat preview, and appending it requires a separate action.
- Normal workspace tabs carry the investment view identity. Reloading the renderer loses investment content. Existing Orca chat drafts follow Orca's own lifetime after explicit append.
- Applying a preview checks the draft and base revision. Only reviewed definitions become visible to sibling workspaces. Disabling a view retains the prior definition. Chat questions, excerpts, references and portfolio statements stay private to the draft.
- A local citation identifies a definition and revision. External references require a matching live session grant. Aborting it drops affected references and pending reviews while preserving authored text. No service currently supplies these grants.

## Private paper holdings

Open Portfolio to the side of your local chat. Select **Enter a paper holding**, then allow review for the visible conversation. The desktop host checks the signed-in or local profile, session record, open chat tab, project or standalone bot Home, and membership. Both the work starter and the tab holder must be the owner. Private actions require an owner-only creation record on the conversation root or an explicit owner starter on the matching worker dispatch. Conflicting or unknown records block access. Ordinary project chats can lack a record and still work as chats. It reads no transcript. Enter a current quantity as decimal text. Review is separate from confirmation. A correction targets the selected row ID. Repeating a name creates another row. Refresh reads confirmed positions only.

This account-free book lives only while the selected split and grant remain active. Leaving the panel, changing the chat, hiding the document, host replacement or losing access ends the session and clears its entries. Reopening starts an empty book with a new grant. Holding revisions and review IDs exist only in memory. No broker, execution, valuation, external import, knowledge write, chat append or disk save is part of this flow. Remote, WSL, teammate, group, project-bound bot, ambiguous or unverified sessions cannot open a book. The independent chat draft actions remain available without a book.

## First private knowledge configuration

In Setup, with a local chat visible beside it, enter World and Lens field labels and choose the conversation for review. Only the two labels are proposed. This needs its own single-use owner check and the desktop knowledge host's separate consent, draft and publication decisions. A paper session grants no knowledge access. If review is interrupted, the result may be unknown and a private draft may remain. An unavailable host leaves window-local editing and drafts usable. The host supports a new local project or standalone bot with blank configuration. No private values are imported into views, chat or the watchlist.

## Integration dependencies

### #132

The storage interface needs to resolve authorized owner and workspace identities, list available sources, return revisioned definitions and exact citation excerpts, and conditionally apply a reviewed change against its base revision. Each citation needs stable source and object identities, display labels, revision, location and excerpt. Reject stale writes and require another preview. Scope private drafts separately. Never infer ownership from labels. The current window-local version numbers and manually entered asset names have no external authority.

### #165

The session host needs to supply permission-filtered capabilities, revocable source grants and proposals for a specific viewer, execution host, owner, workspace instance and conversation. Revalidate the destination at use time. Invalidate outstanding approvals and revoke access on disconnection, retargeting, permission loss or session disposal. A proposal can populate a draft only after its identity and revision are checked. Applying configuration and sending chat remain separate user actions.

### Obsidian (#176)

Offer only explicitly authorized routes from that session. A trusted control must confirm the selected connection. Any creation requires a separate confirmation showing the exact destination and full content. Discard a stale preview and require another confirmation if the route, session, revision or content changes. Agent text cannot confer consent. Until the trusted host and approval interface are available, investment setup exposes no vault discovery, connection, reading or writing actions.
