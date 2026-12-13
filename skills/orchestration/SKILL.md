---
name: orchestration
description: >-
  Run work in separate Loupist worker agents and get their results back. Use when
  the user invokes /orchestration, asks for Loupist workers or supervision
  (monitor, task DAGs, ask/reply, decision gates), or asks to split,
  parallelize or fan out code changes across agents, worktrees or branches;
  use Loupist workers for those. Also use when the work needs a different agent
  (such as Codex from Claude) or its own Loupist workspace: "Have Codex (or
  Claude) review this and report back" means a Loupist worker of that agent.
  Also use when you are a dispatched worker (a prompt with Task and Dispatch
  IDs: ask, worker_done). Unless the user asks for Loupist workers or a named
  agent, searches, reads and research in your workspace stay with your own
  subagents, even in parallel. Use `loupist-cli` to hand work off
  with nothing expected back ("hand off", "handover", "give this to another
  agent", "another worktree"), and for terminal control, shell commands,
  worktree management, and reading or waiting on terminals.
---

# Loupist Orchestration

This discovery stub loads the version-matched guide from the Loupist executable used for this session.

Never substitute a non-Loupist subagent tool when the user asked for Loupist orchestration.

Use the session’s `ORCA_CLI_COMMAND` executable when set. Otherwise use `loupist-dev` in a development session or `loupist` in an installed session. Keep that executable for every command.

## Load the version-matched guide before running Loupist commands

```text
loupist skills get orchestration
```

That prints the compact, version-matched guide for the exact binary that will handle your
next commands. It covers the normal local coordinator loop and dispatched-worker
obligations. For a conditional action gate such as remote placement, uncertain release
recovery, or expanded DAG work, load only the reference that gate names with
`loupist skills get orchestration --reference references/<file>.md`
(`--references` lists the names). If that binary rejects `--reference`, run
`loupist skills get orchestration --full` and read the named bundled reference before acting.

Use the selected executable's `--help` for commands or flags the guide does not cover. A
`runtime_unavailable` error is usually transient while Loupist is busy or restarting: wait a few
seconds and retry the command. Before retrying a command that changes something, check whether
it already took effect, and reuse any request ID the error names. `loupist open` can bring Loupist's
window to the front over the user's work, so never run it to retry a failed command. Run it only
when the user asks, or when Loupist is really not running: `loupist status --json` reports
`result.app.running: false` and no `result.app.restarting`, or every command, `loupist status` included, still cannot connect
after about 30 seconds of retries. If a command fails with `runtime_access_denied`, your
sandbox blocked the connection: re-run it with escalated permissions, and do not run
`loupist open` or restart Loupist. If `skills get` is unknown,
explain that updating Loupist restores the guide; use `--help` for read-only discovery and do not
guess unsupported commands.
