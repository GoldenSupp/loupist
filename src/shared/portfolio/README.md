# Portfolio observations

Import `createPortfolio` and the DTO types from `./portfolio`. This in-memory module has no transport, persistence, trading or renderer hooks.

## Authority

Create one instance per authorized stream with `createPortfolio(scope, signal, knownCurrencies)`. The trusted caller resolves the current scope again for each operation. Pass only the declared scope fields. Preserve the Investing view's opaque `viewer`, `host`, `kind`, `owner`, `workspace` and optional `instance` values, including folder or repository fallback owners. Use the structured conversation entity ID as `sessionId`. Supply stable source, route, grant, stream and account IDs plus explicit `paper` or `live` mode. Only a conversation may have a null account.

Keep the handle and approval operations private. Bind each callback to its original grant, validate the source and account, and cap input size before decoding plain JSON. A matching ID cannot establish authority. Abort on permission loss, retargeting or disposal, drop cached results and recheck access before delivery. A new grant needs a fresh ID and instance. Abort clears state and permanently denies access through the old handle. The handle remembers original object keys for its lifetime.

## Recording

- `draft(scope, statement, nowUs)` replaces the pending review and returns a frozen review or null. Keep the original text and show the exact interpreted holdings to the user. Only a trusted, explicit approval may call `confirm(scope, review)` with that same object. `discard(scope, review)` cancels it. Only a nonempty `current` statement can update holdings. Restate changes as current absolute quantities for review. Omitted positions remain unchanged. Read results exclude private draft text.
- `ingest(scope, frame, nowUs)` accepts normalized tool snapshots and deltas. Stamp the captured grant ID in the adapter. Start with an explicitly complete snapshot, which replaces the stream, including an empty stream. Each delta supplies the previous revision and its immediate successor, complete replacement rows and explicit removals. Use stable position IDs within a stream, never aggregate by label. A position may have a host-resolved 32-character lowercase hex knowledge asset ID or null.
- The positive integer stream revision orders deliveries. Keep the original knowledge object reference (`sourceId`, `objectId`, `revision`, `representation`) distinct from this sequence. Each accepted observation needs a new original. Exact head retries are idempotent. Older revisions cannot roll back the head. A contradictory head, replayed original, backward observation on a newer revision, missing base or unknown removal requires a covering snapshot. Call `disconnect(scope)` on a transport gap while a grant remains valid. Resume with a new complete snapshot above the last head and covering both the highest skipped revision and the latest skipped observation time.

## Reading

`read(scope, nowUs, maxAgeUs)` returns null on denied scope or invalid clock. Only `ready` exposes positions. Each row retains its own observation. Timestamps and ages use safe integer UTC epoch microseconds and microsecond durations. Send decimal text and its exact fractional digit count, up to 128 digits. Keep source units unchanged. A valuation is the reported total with its own currency and observation time, which can predate the holding. An updated row can carry an older valuation. Missing, unrecognized and expired values remain inspectable. Only `current` values are within the caller's age limit and recognized currency set, which defaults to empty. No price, FX, total or asset identity is inferred.

## Cash and unrealized P&L

Only `holding.isCash === true` identifies a cash balance. Preserve its exact `quantity`, `unit` and `currency` as supplied. An absent flag leaves the row unclassified. Never infer cash from a label, missing asset ID or currency. Distinguish rows by `positionId`, even for identical symbols.

Optional `holding.unrealizedPnl` is the source-reported amount for this position, with the same exact signed decimal `amount`, `unit`, nullable `currency` and `observedUs` as a valuation. Its currency and observation time are independent of the valuation. Neither time may exceed the enclosing observation. Omission or null means missing. A reported zero retains its scale. Read `position.unrealizedPnlStatus` independently of `valuationStatus` using the same currency set and age limit. No gain, exchange rate, conversion or total is calculated.

Show both fields in the exact review before explicit confirmation. A confirmed correction or tool upsert replaces the entire named row, so omitted optional fields do not carry forward. Other positions keep their original observations. A complete snapshot replaces all rows.
