import { AsyncLocalStorage } from 'node:async_hooks'

// Conversation copies resolve the same tools without replacing the running chat's launch state.
export const sessionMcpLaunchRead = new AsyncLocalStorage<string>()
