---
name: loupist-chart
description: Read chart citations, draw agent overlays, load OHLCV or stream provider frames into Loupist.
---

# Loupist chart

Prefer the native interactive Chart (`loupist chart`) for a symbol's price, candlesticks and indicators. Reserve Inline visuals HTML for multi-asset comparison dashboards, custom reports and diagrams.

Use the local desktop owner's CLI in the intended project or folder workspace. Add `--workspace <id>` when outside it. Use `--object` for every object except the default synthetic LUMA example. Keep independent listings, feeds and price bases under separate IDs. Confirm permission before importing or sharing provider data. These are research annotations. No order is placed.

```sh
loupist chart list --json
loupist chart open --object LUMA --json
loupist chart timeframe --object LUMA --tf 1D --json
loupist chart indicator --object LUMA --add RSI --json
loupist chart indicator --object LUMA --remove RSI --json
loupist chart read-selection --object LUMA --json
loupist chart draw --object LUMA --kind level --points '[{"timestamp":1792368000000,"value":113.1}]' --text Support --json
loupist chart zone --object LUMA --points '[{"timestamp":1792368000000,"value":113.1},{"timestamp":1793232000000,"value":114}]' --text Review --json
loupist chart mark --object LUMA --kind earnings --points '[{"timestamp":1792368000000,"value":118.3}]' --text Q3 --event-date 2026-10-19 --published-at 2026-10-20 --json
loupist chart clear --object LUMA --json
```

Open requests a focusless reveal in the active workspace. Pass `--session <session-id>` to anchor it beside a chat. Occupied splits may leave the chart in the workspace list. Select bars in the chart with the range tool or Shift and arrows. Read the returned selection, original source, drawings and event dates. Use `--revision <selection-uuid>` on open or read-selection for immutable replay after corrections. Report publication separately from occurrence. Current drawings include user levels. Clear removes only agent overlays. Draw accepts level, ray, text or two-point trend. Mark accepts buy, sell, earnings or news. Identify simulated trades explicitly.

Study names are MA, EMA, BOLL, VOL, MACD, RSI and KDJ. Supported intervals are 1m, 5m, 15m, 1H, 4H, 1D, 1W and 1M. Aggregation uses UTC buckets and Monday weeks. Supply already aligned bars for the desired time basis. Finer intervals require a finer source. Missing volume stays unknown and suppresses VOL. Close-only rows open in the price table.

## Data input

Load replaces current history and starts a fresh sequence. Pipe an ascending array of up to 10,000 bars or an object with bars and optional events (eventDate, publishedAt or null, text). Use finite JSON numbers and UTC milliseconds. Pipe provider frames as NDJSON from an approved WebSocket bridge, Python, Node or MCP adapter. A line may batch up to 256 frames within 64 KiB.

```sh
echo '[{"timestamp":1792416540000,"open":106,"high":108,"low":105,"close":107,"volume":120}]' | loupist chart load --object DEMO --source synthetic --tf 1m --json
echo '{"type":"tick","atMs":1792416600200,"price":107.2,"size":10}' | loupist chart stream --object DEMO --stream-id demo --json
echo '{"type":"bar","bar":{"timestamp":1792416660000,"open":107,"high":109,"low":106,"close":108}}' | loupist chart stream --object DEMO --stream-id demo --seq 2 --json
```

Each line receives a receipt. Resume the same stream with `--seq` one above feed.seq. Do not mix cumulative bar images and incremental ticks in one bucket. Same-time bars replace the last image. For corrections send `{"type":"correct","baseRevision":3,"bar":{"timestamp":1792416540000,"close":106}}` using the current data revision and complete replacement values. Send `{"type":"heartbeat"}` every 15 seconds or `{"type":"reconnect"}` on disconnect. After 30 seconds without input the badge becomes stale. On gaps resume at the first missing batch. Transport reconnects and backfill belong to the producer.
