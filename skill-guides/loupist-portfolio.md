---
name: loupist-portfolio
description: Inspect workspace holdings and submit reviewed portfolio snapshots or incremental changes.
---

# Loupist portfolio

Ask the owner to allow CLI access in Portfolio. Use `--workspace <id>` outside the workspace. Keep temporary Paper drafts separate. No order or broker access is provided.

1. Read `loupist portfolio list --pending --json`. Choose a book and use its current revision. New books start at zero.
2. Pipe one UTF-8 JSON frame to `loupist portfolio propose --stdin --request-id <id> --json`. Review every addition, replacement and removal. Only send complete snapshots when omitted rows should be removed.
3. Use `loupist portfolio apply <proposal-id> --expected-revision <n> --json` to check approval. Only the desktop user can approve. Report pending changes as pending. Use `loupist portfolio discard <proposal-id> --json` to cancel a draft. To review an inverse change, run `loupist portfolio undo --book <book> --expected-revision <n> --json`.
4. For an uncertain reply use `loupist portfolio list --request-id <id> --json`. Never retry a changed payload with the same ID.

Synthetic example

```json
{
  "schema": "portfolio.v1",
  "book": "demo",
  "stream": "demo-1",
  "seq": 1,
  "baseRevision": 0,
  "observedUs": 1800000000000000,
  "kind": "snapshot",
  "complete": true,
  "holdings": [
    {
      "positionId": "p1",
      "name": "Example",
      "unit": "shares",
      "quantity": { "value": "2.50", "scale": 2 }
    }
  ]
}
```

Each holding requires `positionId`, `name`, `unit` and `quantity`. Optional fields are `assetId`, `market`, `currency`, `isCash`, `costBasis`, `valuation` and `unrealizedPnl`. Use uppercase three-letter currency codes. For cash include `"isCash":true,"currency":"USD","unit":"USD"` with the cash amount in quantity. A per-share purchase cost can be represented as `"costBasis":{"amount":{"value":"135","scale":0},"unit":"USD/share","currency":"USD","observedUs":1800000000000000}`. Valuation and unrealized P&L use the same shape. Use actual Unix microsecond times no later than the frame observation. Omit unknown values. Never treat cost as current market value.

Use `loupist portfolio ingest --stdin --json` for a single provider frame or `loupist portfolio stream --stdin --json` for NDJSON. Read each acknowledgement before continuing. Untrusted streams pause at review. After a snapshot, a delta uses `"kind":"delta"`, whole-position `upserts` and explicit `removed` IDs instead of holdings and complete. Increase the sequence by one per frame. Send at most 1 MiB and 1,024 changes per frame. Keep exact decimal strings, units, currency and independent observation times. Never infer zero, prices or currency conversions.

Only the owner can preview and pin a self-contained Node script in Portfolio. The rule permits consecutive delta upserts on that process for at most one hour. Snapshots, removals and changed scripts require review. Stop the script in Portfolio to revoke it.
