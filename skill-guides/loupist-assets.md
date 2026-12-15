---
name: loupist-assets
description: Search cached asset references and edit a workspace Watchlist.
---

# Loupist assets

The bundled catalog is empty. Add a manual label or select a privately cached listing by its exact FIGI in the desktop Watchlist. Saved entries remain visible when their original evidence is missing. Only use an entry’s optional `quote` for live prices. It comes from the current workspace chart stream or a live portfolio stream. Missing prices and changes are unknown.

Holdings are separate. Read `loupist skills get loupist-portfolio` for direct updates and undo.

Read `loupist watchlist list --json` from the workspace directory or pass `--workspace <id>` to each Watchlist command. Use the returned revision for exactly one write.

```sh
loupist watchlist add "Example holding" --expected-revision 0 --json
loupist watchlist remove <row-id> --expected-revision 1 --json
```

The numbers illustrate an empty list and one successful add. Use actual revisions and row IDs. On conflict or a lost response, read again and reconcile by objectRef, revision and requestId. Duplicate rows are valid. Never retry a write blindly. Only the local desktop owner can edit this list.
