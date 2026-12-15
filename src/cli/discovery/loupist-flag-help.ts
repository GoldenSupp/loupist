export const PROGRAM_FLAG_HELP: Record<string, string> = {
  workspace:
    '--workspace <id>       Workspace ID from worktree current (defaults to this workspace)',
  id: '--id <id>              Program ID from program list',
  name: '--name <name>          Display name in Automations',
  command: '--command <executable> Local executable, such as python3 or node',
  args: '--args <json>          JSON array of literal string arguments',
  kind: '--kind <kind>          daemon or scheduled',
  mode: '--mode <label>         paper, live, data or research (label only)',
  cwd: '--cwd <directory>      Working directory inside the workspace (default .)',
  schedule: '--schedule <schedule>  Local cron expression or interval such as 10s, 5m or 1h'
}

export const PORTFOLIO_FLAG_HELP: Record<string, string> = {
  workspace: PROGRAM_FLAG_HELP.workspace,
  book: '--book <id>            Stable portfolio ID in this local profile',
  name: '--name <name>          Portfolio display name',
  mode: '--mode <live|paper>    Portfolio mode',
  'request-id': '--request-id <id>      Unique request ID for retry or receipt lookup',
  'expected-revision': '--expected-revision <n> Require this current portfolio revision',
  'before-revision': '--before-revision <n>  Return earlier changes, newest first',
  stdin: '--stdin                Read UTF-8 JSON frames from standard input',
  pending: '--pending              Include workspace drafts'
}
