/** Orca's Claude status hooks as a plugin folder, for a Claude whose config folder Orca never hooked. */
export const CLAUDE_HOOK_PLUGIN_DIR_ENV = 'ORCA_CLAUDE_HOOK_PLUGIN_DIR'

export const CLAUDE_HOOK_PLUGIN_NAME = 'orca-status-hooks'

// Whole base64 triples inside UTF-16LE ".loupist-desktop" at each possible alignment.
const encodedDirectory =
  'LgBsAG8AdQBwAGkAcwB0AC0AZABlAHMAawB0AG8A|AGwAbwB1AHAAaQBzAHQALQBkAGUAcwBrAHQAbwBw|bABvAHUAcABpAHMAdAAtAGQAZQBzAGsAdABvAHAA'
export const CLAUDE_MANAGED_HOOK_COMMAND_PATTERN = String.raw`\.loupist-desktop(/|\\\\)agent-hooks|-EncodedCommand [A-Za-z0-9+/]*(${encodedDirectory})`
