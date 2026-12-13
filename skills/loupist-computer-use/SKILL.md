---
name: loupist-computer-use
description: >-
  Drives the GUI of a local app window in the background through `loupist computer`,
  without bringing it forward or taking the user's keyboard and pointer where the
  platform allows: accessibility tree, clicks, typing, menus, dialogs, and screenshots
  in native apps and external browser windows (Chrome, Edge, Safari) or webviews.
  Prefer a programmatic path (shell, filesystem, git, HTTP, existing CLIs) whenever
  it can complete the task. Use only when an app window needs GUI control those
  cannot reach. Do not use for Loupist's embedded browser (`loupist-cli`).
---

# Loupist Computer Use

This discovery stub loads the version-matched guide from the Loupist executable used for this session.

Use the session’s `ORCA_CLI_COMMAND` executable when set. Otherwise use `loupist-dev` in a development session or `loupist` in an installed session. Keep that executable for every command.

## Load the version-matched guide before running Loupist commands

```text
loupist skills get computer-use
```

Read the guide without `--json`. Use `--help` to check flags. If a write loses its reply, read current state before deciding whether to retry.
