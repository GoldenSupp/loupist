---
name: loupist-execution
description: Send a program request to an existing chat and recover or claim its typed result.
---

# Loupist execution

Run `loupist execution` through the session PATH. Keep the same selected runtime, caller, workspace and chat throughout. Every command needs `--json --workspace <workspace-id> --session <session-id>`. A paired runtime also needs its original `--environment <host>`. The owning runtime must be online. If support is missing, stop.

## Send one request

Only send when the user or program explicitly requests an agent. Save a unique request ID and the exact input before the call. Pipe up to 16 KiB of UTF-8 JSON into `execution agent call --request-id <id> --mode result`. Supply the chat's agent and set `queue` to true to allow queuing behind an active turn. Replace the example deadline with a future Unix timestamp in milliseconds.

```json
{
  "agent": "codex",
  "input": "Check whether the provided example is consistent.",
  "queue": true,
  "deadline": 2000000000000,
  "schemaVersion": 1,
  "schema": {
    "type": "object",
    "additionalProperties": false,
    "required": ["consistent"],
    "properties": { "consistent": { "type": "boolean" } }
  }
}
```

Use 1–32 required string, number, integer or boolean fields. The host supplies a run ID and requires a matching versioned JSON response. For a receipt alone, use `--mode dispatch` and omit deadline, schema and schemaVersion.

## Recover and continue

- After a lost reply, use `execution run show --request-id <id>`. Keep the original ID. Never resubmit under a new ID to resolve uncertainty.
- Use `execution run wait --run <run-id> --timeout <seconds>` for up to 60 seconds. Read the returned status. A timeout leaves the chat running. Leave confirmation to the user. Hold on unknown, invalid or unverified delivery.
- Read a verified result with `execution run results --run <run-id>`. To gate a continuation, use `execution run claim --run <run-id> --request-id <original-id>` and continue only when that claim returns the typed result. Persist your own checkpoint. A lost claim reply requires reconciliation.
- To stop a verified running turn, read its current revision and use `execution run cancel --run <run-id> --revision <revision> --request-id <new-stop-id>`. A stop request needs separate confirmation in the receipt. A queued card or ambiguous turn cannot be stopped here.
