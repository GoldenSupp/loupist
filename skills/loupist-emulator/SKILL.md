---
name: loupist-emulator
description: >-
  iOS Simulator control from inside Loupist, with the live device view in Loupist's
  emulator pane. Use when driving a booted Apple Simulator on macOS: taps,
  gestures, typing, hardware buttons, rotation, and the accessibility tree, or
  when an iOS change needs simulator evidence. For an Android device or emulator
  use the Android emulator skill; build and install the app with xcodebuild or
  simctl first.
license: Apache-2.0
---

# Loupist Emulator

This discovery stub loads the version-matched guide from the Loupist executable used for this session.

Prefer Loupist over raw `serve-sim` or direct `simctl` for simulator control inside Loupist; it
handles device scoping, helper lifecycle, and worktree context.

Use the session’s `ORCA_CLI_COMMAND` executable when set. Otherwise use `loupist-dev` in a development session or `loupist` in an installed session. Keep that executable for every command.

## Load the version-matched guide before running Loupist commands

```text
loupist skills get loupist-emulator
```

Read the guide without `--json`. Use `--help` to check flags. If a write loses its reply, read current state before deciding whether to retry.
