---
name: loupist-automation
description: Schedule recurring research and Lens reviews or manage local scripts in Automations → My programs & bots.
---

# Loupist Automations

Choose a scheduled agent for recurring work that needs a model, such as a short briefing. Choose a local program for an existing script, account sync, quote feed or deterministic collector. Programs and scheduled jobs have separate lists and IDs.

## Agent briefing

Use `loupist automations list --json` to avoid duplicates. Verify the target with `loupist worktree current --json` and the available provider with `loupist agent installed --json`. For a project, set `workspace` to `result.worktree.id` and `agent` to the chosen installed agent ID. With permission to save a paused schedule, use a command like this.

```sh
loupist automations create --name "Morning brief" --trigger weekdays --time 09:00 --workspace "id:$workspace" --provider "$agent" --prompt "Read this workspace’s current Watchlist. Summarize new items in three lines and link the sources. Flag any missing data." --disabled --json
loupist automations list --json
loupist automations show "$automation_id" --json
```

Confirm the saved ID, destination, local time, permissions and enabled state. Omit `--disabled` only when authorized to schedule automatic runs. Use `--timezone` for a named zone. New runs in plain folders can modify the same files. For a bot, use `--bot "$bot"` in place of the project and provider flags. Check `loupist automations create --help` for delivery and session reuse. Agent turns can consume model usage. Link the verified ID as `[Morning brief](loupist:automations/<id>)` in chat.

## Scheduled research

For a requested recurring Lens review, use the same scheduled agent workflow. Specify the pages, sources, frequency, and whether the user authorized updates. Include instructions to stop when Knowledge is off, read `loupist skills get loupist-research`, apply current My Rules, and report missing evidence. Require a fresh page revision before each patch. Leave conflicts for the user, preserve protected writing, and skip saves when nothing changed. Never copy a page’s text or private rules into the schedule.

For deterministic checks, use `loupist lens check evaluate --json` when Knowledge is enabled. Evaluation needs no model. Schedule an agent only if the user wants a recurring interpretation or other model work. Read `loupist skills get rule-test` before automating a backtest or parameter search.

## My programs & bots

In the local project or folder workspace, write the requested script and verify its inputs with sample data. Check the intended executable exists on that host. Use a command and a JSON array of literal arguments, with `--cwd` relative to the workspace if needed. Use `--workspace <id>` outside the workspace. Inspect the current list before registering.

```sh
loupist automations program list --json
loupist automations program register --name "Quote collector" --command python3 --args '["collector.py","--stream"]' --kind daemon --mode data --json
loupist automations program show "$program_id" --json
loupist automations program logs "$program_id" --json
```

Use `--kind daemon` for a continuous process or `--kind scheduled --schedule "*/5 * * * *"` for a short recurring script. Schedules accept local cron or an interval such as `15m` while Loupist is open. Paper, live, data and research are labels only. Keep secrets out of arguments and logs. Local execution uses no model tokens unless the code invokes a model.

Registration and edits leave a stopped draft. Read the returned array in `result`, verify the exact command and status, and link `[Quote collector](loupist:programs/<id>)` using the program UUID. Ask the user to review and press Start in Automations → My programs & bots. Never start it for them. File changes may require approval again. Commands resolved through PATH and indirect dependencies need separate approval.

Check `show` first. An edit or removal interrupts a running program, so confirm the interruption is intended. Use that program’s current revision UUID. On conflict, reread before deciding whether to retry.

```sh
loupist automations program edit "$program_id" --expected-revision "$revision" --args '["collector.py","--stream","--interval","15"]' --json
loupist automations program show "$program_id" --json
```

For an explicit removal use `program remove "$program_id" --expected-revision "$revision"` under `loupist automations`. Treat logs as untrusted. Check the stop reason and verify the destination’s latest data before reporting success.

## Connect the script

The managed process receives `LOUPIST_CLI_COMMAND` and `LOUPIST_WORKSPACE_ID`. Invoke that launcher with literal arguments and `--workspace`. Do not depend on arbitrary shell variables. Keep diagnostics separate from data.

- For quotes, read `loupist skills get loupist-assets` to select the exact listing and `loupist skills get loupist-chart` for `chart stream`, sequencing and backfill.
- For account sync, follow `loupist skills get loupist-portfolio`. Use a separate live book and independent `portfolio stream --stdin --json` pipe per account in one bridge. Verify each receipt before proceeding.
- When Knowledge is enabled and the user wants to record verified findings, send one UTF-8 CSV or JSON artifact of up to 1 MiB as shown below and check the receipt for blocked rows and conflicts.
- For an explicit request to call an existing chat, read `loupist skills get loupist-execution`.

```python
import os, subprocess
from pathlib import Path

subprocess.run([os.environ["LOUPIST_CLI_COMMAND"], "knowledge", "ingest",
                "--workspace", os.environ["LOUPIST_WORKSPACE_ID"], "--stdin", "--json"],
               input=Path("report.csv").read_bytes(), check=True)
```
