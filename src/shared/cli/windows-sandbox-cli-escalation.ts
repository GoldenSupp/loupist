/** Codex's Windows sandbox account cannot read Loupist's install (#49301) or its runtime metadata (#56562),
 *  so its shell cannot run the CLI or reach Loupist. `laterCommand` names the command the agent most needs
 *  to keep working, such as worker_done. */
export function windowsSandboxCliEscalationRule(cli: string, laterCommand: string): string {
  return `On Windows, if a sandboxed shell reports \`${cli}\` as not recognized or access denied before Loupist itself runs, or \`${cli}\` reports permission denied reading Loupist runtime metadata or connecting to Loupist, the sandbox cannot reach Loupist: re-run that command, and later \`${cli}\` commands including ${laterCommand}, with escalated permissions.`
}
