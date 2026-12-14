import { access, constants } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import type { TuiAgent } from '../../../shared/agent-launch/catalog/tui-agent'
import { unlistedModelLabel } from '../../../shared/agent-session/options/model-catalog/model-id-label'
import { getCommitMessageAgentCapability } from '../../../shared/source-control/ai/generation/commit-message-agent-spec'
import type { WorldProcessingRoute } from '../../../shared/world-processing'
import {
  resolveStructuredAgentCommandAsync,
  type StructuredAgentCommandSettings
} from '../../native-chat/agent-launch/structured-agent-command-resolution'
import { structuredAgentRuntimeMetadata } from '../../runtime/agent-session/installation/structured-agent-runtime-metadata'
import { key } from '../contract'
import { route } from './contract'
import { isolationForWorldAgent, providerForWorldAgent } from './orca-agent'
import type { Capability } from './processor'

export type ResolvedCommand = {
  command: string
  prefixArgs: string[]
  env: Record<string, string>
}

export function unavailable(reason: NonNullable<Capability['reason']>): Capability {
  return {
    choices: [],
    stamp: key('processing.unavailable', reason),
    reason,
    async execute() {
      throw new Error('unavailable')
    }
  }
}

export async function resolveAgentBinary(
  agent: TuiAgent,
  env: Record<string, string>,
  settings: StructuredAgentCommandSettings | undefined
): Promise<ResolvedCommand | null> {
  const metadata = structuredAgentRuntimeMetadata(agent)
  if (metadata?.chatProgram) {
    try {
      const resolved = await metadata.chatProgram.resolve(env, settings ?? {})
      if (isAbsolute(resolved.command)) {
        await access(resolved.command, constants.X_OK)
        return {
          command: resolved.command,
          prefixArgs: [...resolved.prefixArgs],
          env: resolved.env
        }
      }
    } catch {
      /* Fallback to generic executable lookup when structured chat program resolution misses. */
    }
  }
  const spec = getCommitMessageAgentCapability(agent)
  const fallbackName = spec?.id === 'cursor' ? 'cursor-agent' : undefined
  try {
    const { command, prefixArgs } = await resolveStructuredAgentCommandAsync(
      agent,
      settings ?? {},
      { pathEnv: env.PATH, homePath: env.HOME },
      fallbackName ? { command: fallbackName } : {}
    )
    if (isAbsolute(command)) {
      await access(command, constants.X_OK)
      return { command, prefixArgs: [...prefixArgs], env }
    }
  } catch {
    return null
  }
  return null
}

export function buildAgentRouteChoices(
  agent: TuiAgent,
  rawModels: { id: string; label?: string }[]
): WorldProcessingRoute[] {
  const isolation = isolationForWorldAgent(agent)
  const seen = new Set<string>()
  const choices: WorldProcessingRoute[] = []
  for (const row of rawModels) {
    if (seen.has(row.id)) {
      continue
    }
    seen.add(row.id)
    try {
      const provider = providerForWorldAgent(agent, row.id)
      const label = row.label?.trim() || unlistedModelLabel(agent, row.id)
      choices.push(
        route.parse({
          agent,
          provider,
          model: row.id,
          option: row.id,
          label,
          isolation
        })
      )
    } catch {
      /* Skip model IDs that do not satisfy route schema constraints. */
    }
  }
  return choices
}
