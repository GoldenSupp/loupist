---
name: loupist-portfolio
description: Manage profile portfolios, stream positions and quotes, inspect history and undo changes.
---

# Loupist portfolio

Portfolios are shared by all local workspaces in this Loupist profile. Use `--workspace <id>` outside the workspace. Changes affect local records only. There is no order or broker access.

1. Read `loupist portfolio list --json`. Select the intended stable book ID, mode and current revision. Use `loupist portfolio summary --book <id> --json` for totals grouped by unit and currency.
2. Create with `loupist portfolio create --book <id> --name "Display name" --mode paper` or `--mode live`. Rename with `loupist portfolio rename --book <id> --name "New name" --expected-revision <n>`. Renaming preserves the ID. Use `loupist portfolio delete --book <id> --expected-revision <n>` only when requested.
3. For verified changes, pipe one UTF-8 JSON frame to `loupist portfolio ingest --stdin --request-id <id> --json`. This commits immediately. A first snapshot for an unknown book creates a live book at base revision zero. Only use complete snapshots when omitted rows should be removed.
4. Inspect `loupist portfolio history --book <id> --json`, paging with `--before-revision <n>`. Undo the latest change (including deletion) with `loupist portfolio undo --book <id> --expected-revision <n>`. Deleted books and their revisions appear in `deletedBooks`. After undo, resnapshot if stale.
5. If a draft was requested, use `portfolio propose --stdin`, `portfolio list --pending`, then `portfolio apply <proposal-id> --expected-revision <n>` or `portfolio discard <proposal-id>`. For a lost reply use `portfolio list --request-id <id>` from the same workspace. Never reuse a request ID with changed data.

Synthetic example

```json
{
  "schema": "portfolio.v1",
  "book": "demo",
  "stream": "demo-1",
  "seq": 1,
  "baseRevision": 0,
  "observedUs": 1700000000000000,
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

Each holding requires `positionId`, `name`, `unit` and `quantity`. Optional fields are `assetId`, `market`, `currency`, `isCash`, `costBasis`, `valuation` `unrealizedPnl` and `quote`. Currency codes include USD, KRW, USDT, USDC and BTC. For cash include `"isCash":true,"currency":"USD","unit":"USD"` with the cash amount in quantity. A per-share purchase cost can be represented as `"costBasis":{"amount":{"value":"135","scale":0},"unit":"USD/share","currency":"USD","observedUs":1700000000000000}`. Valuation and unrealized P&L use the same shape. Use actual Unix microsecond times no later than the frame observation. Omit unknown values. Never treat cost as current market value.

Pipe NDJSON from any local producer to `loupist portfolio stream --stdin --json`. User-started programs can invoke `LOUPIST_CLI_COMMAND` with `--workspace` and `LOUPIST_WORKSPACE_ID`. Keep the pipe open and read each receipt before continuing. Stop on errors or a resnapshot request. After a snapshot, send `"kind":"delta"` with whole-position `upserts` and explicit `removed` IDs. Increase the sequence by one and use the last committed revision as `baseRevision`. Keep each frame within 1 MiB and 1,024 changes.

To publish a live unit price for Watchlist, supply a matching asset identifier, symbol or name and a provider quote such as `"quote":{"price":103.5,"changePercent":1.2,"observedUs":1700000000000000}` on a live book stream. Omit unknown fields. Never infer a unit price from position valuation or cost, or a percent change from P&L.
