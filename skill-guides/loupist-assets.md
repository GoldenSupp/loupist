---
name: loupist-assets
description: Search offline OpenFIGI listings and edit a workspace Watchlist.
---

# Loupist assets

Run `loupist asset search "SHOP" --json`. Choose the listing FIGI explicitly when several venues match. A ticker alone is a manual label. A stale match is offline evidence, never a live price.

Holdings are separate. Read `loupist skills get loupist-portfolio` for reviewed changes.

Read `loupist watchlist list --json` from the workspace directory or pass `--workspace <id>` to each Watchlist command. Use the returned revision for exactly one write.

```sh
loupist watchlist add BBG004DW5NB8 --expected-revision 0 --json
loupist watchlist remove <row-id> --expected-revision 1 --json
```

The numbers illustrate an empty list and one successful add. Use actual revisions and row IDs. On conflict or a lost response, read again and reconcile by objectRef, revision and requestId. Duplicate rows are valid. Never retry a write blindly. Only the local desktop owner can edit this list.
