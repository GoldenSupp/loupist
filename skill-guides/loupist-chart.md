---
name: loupist-chart
description: Load, open and annotate native Charts, share exact selections and stream live ticks or bars.
---

# Loupist Charts

Use the native interactive Chart for prices and indicators. Use custom visuals for bespoke comparisons and reports. Run the local owner CLI in the project or folder workspace, or pass `--workspace <id>`. Commands except `list` require `--object <id>`. For a watched listing, copy the exact `chartId` from `loupist watchlist list --json`. Use distinct IDs for different feeds and price bases. LUMA is a synthetic example.

## Load and open

Check `loupist chart list --json` before importing. `load` replaces current history and resets the feed sequence. Reuse an ID only for the same series with permission to replace it. Pipe an array of 1–10,000 bars, or an object with `bars` and optional `events` (each has `eventDate`, `publishedAt` or null, and `text`). Use finite JSON numbers, increasing UTC milliseconds aligned to the source interval, and a source label. Input is limited to 2 MiB.

```sh
echo '[{"timestamp":1704067200000,"close":100},{"timestamp":1704153600000,"open":101,"close":102},{"timestamp":1704240000000,"close":101}]' | loupist chart load --object "Asset / A" --source "Example prices" --tf 1D --json
loupist chart open --object "Asset / A" --json
loupist chart read-selection --object "Asset / A" --json
```

Check `result.source`, `count`, `last` and `coverage`. Only `timestamp` and `close` are required per bar. Keep partial OHLC as given. Any missing open, high or low makes the series a line chart. Complete OHLC supports Candles and Line. Prices opens the table. `open` requests a reveal in the active workspace. Use `--session <session-id>` to anchor beside a chat. An occupied split may leave the chart in the workspace list.

## Return to a citation

Users select a range in Charts with the range tool or Shift and arrows. `read-selection` returns the latest chart and its optional `result.selection`. Read the saved bars, source, drawings and events inside that selection. Top-level events may cover the entire chart. If no range exists, share the chart and invite selection.

```sh
loupist chart read-selection --object "$chart_id" --revision "$selection_id" --json
loupist chart open --object "$chart_id" --revision "$selection_id" --json
```

Use the `selectionId` UUID for `--revision`. The numeric `revision` is the data version. For a clickable reply, use `result.link` for the requested view and `result.selectionLink` for the immutable range. For example, `[Daily prices](loupist:chart/Asset%20%2F%20A)` opens the current chart in this workspace. Links grant no access to other workspaces.

## Studies and overlays

```sh
loupist chart timeframe --object LUMA --tf 1D --json
loupist chart indicator --object LUMA --add RSI --json
loupist chart indicator --object LUMA --remove RSI --json
loupist chart draw --object LUMA --kind level --points '[{"timestamp":1792368000000,"value":113.1}]' --text Reference --json
loupist chart zone --object LUMA --points '[{"timestamp":1792368000000,"value":113.1},{"timestamp":1793232000000,"value":114}]' --text Review --json
loupist chart mark --object LUMA --kind earnings --points '[{"timestamp":1792368000000,"value":118.3}]' --text Q3 --event-date 2026-10-19 --published-at 2026-10-20 --json
```

Intervals are 1m, 5m, 15m, 1H, 4H, 1D, 1W and 1M, with UTC buckets and Monday weeks. Finer intervals require finer data. Check `visibleStudies` for MA, EMA, BOLL, MACD, RSI, VOL (volume required) and KDJ (full OHLC required). Draw a level, ray, text or two-point trend. Mark buy, sell, earnings or news. Distinguish event and publication dates. Drawings never place orders. Label simulations. `loupist chart clear --object LUMA --json` removes agent overlays only.

## Live feed

A local producer connects to the provider, orders data and handles backfill. Use `loupist-automation` for a continuously running bridge. On a new chart, stream directly for daily buckets or load aligned history first to set another resolution. For an existing feed read `result.feed` with `read-selection` before resuming.

```sh
echo '[{"timestamp":1792416540000,"open":106,"high":108,"low":105,"close":107,"volume":120}]' | loupist chart load --object DEMO --source synthetic --tf 1m --json
echo '{"type":"tick","atMs":1792416600200,"price":107.2,"size":10}' | loupist chart stream --object DEMO --stream-id demo --seq 1 --json
echo '{"type":"bar","bar":{"timestamp":1792416660000,"open":107,"high":109,"low":106,"close":108}}' | loupist chart stream --object DEMO --stream-id demo --seq 2 --json
```

Use one JSON line per batch of up to 256 frames and 64 KiB. Start at sequence 1. Wait for each receipt and verify `result.feed.seq` equals the submitted sequence. The CLI increments once per line. A same-time bar replaces the last image. Never mix ticks and a bar image in one bucket. For a correction use the current data revision and complete replacement values, for example `{"type":"correct","baseRevision":3,"bar":{"timestamp":1792416540000,"close":106}}`.

Send `{"type":"heartbeat"}` every 15 seconds while connected and idle. After 30 seconds without input the feed is stale. Check the quote’s observation time separately. Send `{"type":"reconnect"}` on disconnect. Both consume a sequence. On a gap, the CLI returns one `ok: false` line and exits. Resume at `error.data.expectedSequence` with the same stream ID. After a lost reply read the chart again and resume at `feed.seq + 1`. Backfill in order before resuming live trades. A feed change requires a fresh load.
