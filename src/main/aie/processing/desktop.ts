import { executeClaude } from '../../loupist/knowledge/claude'
import { access, constants } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { z } from 'zod'
import { isTuiAgentEnabled } from '../../../shared/agent-launch/catalog/tui-agent-selection'
import { hasExplicitTuiLaunchCommand } from '../../../shared/agent-launch/startup/tui-agent-launch-command-override'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { resolveStructuredAgentCommandAsync } from '../../native-chat/agent-launch/structured-agent-command-resolution'
import { agentModelCatalogInputStamp } from '../../native-chat/agent-model-catalog/agent-model-catalog-input-stamp'
import { agentModelCatalogStore } from '../../native-chat/agent-model-catalog/agent-model-catalog-store'
import { parsePiModelOptionId } from '../../pi/rpc/options/rpc-model-options'
import { resolveProviderExecPath } from '../../provider-process/provider-exec-path'
import { attachedCatalogLaunch } from '../../runtime/agent-session/model-catalog/structured-agent-model-catalog-wiring'
import { key, requireThat } from '../contract'
import type { WorldContext } from '../desktop-knowledge-graph'
import { configurationLifetime } from '../world/publisher'
import { route } from './contract'
import { availableAccounts, executePi } from './pi'
import { createWorldProcessor, type Capability } from './processor'

function unavailable(reason: NonNullable<Capability['reason']>): Capability {
  return {
    choices: [],
    stamp: key('processing.unavailable', reason),
    reason,
    async execute() {
      throw new Error('unavailable')
    }
  }
}

async function resolveAgent(
  context: Pick<WorldContext, 'check'>,
  agent: 'pi' | 'claude'
): Promise<Capability> {
  try {
    context.check()
    const host = getStructuredAgentSessionHost()
    const catalog = host?.deps.modelCatalog
    requireThat(host && catalog && host.deps.agents.definition(agent), 'unavailable')
    const sources = await attachedCatalogLaunch(host)
    requireThat(sources, 'unavailable')
    const { environment, deps } = sources
    const settings = deps.resolveAgentCommandSettings?.()
    const { disabledTuiAgents } = z
      .object({ disabledTuiAgents: z.array(z.string()) })
      .parse(settings)
    requireThat(
      settings &&
        isTuiAgentEnabled(agent, disabledTuiAgents) &&
        !hasExplicitTuiLaunchCommand(settings, agent) &&
        !(await deps.resolveLaunchArgs(agent)).length,
      'unavailable'
    )
    const query = { agent, savedOnly: true, verifiedOnly: true }
    const operation = catalog.captureRead(query)
    const signal = AbortSignal.any([
      operation.signal,
      agentModelCatalogStore.retirements.signal(agent)
    ])
    const check = () => {
      context.check()
      requireThat(
        !signal.aborted && operation.current() && getStructuredAgentSessionHost() === host,
        'stale'
      )
    }
    const env = await environment.resolveAgentEnvironment(agent, true)
    check()
    const accounts = availableAccounts(env)
    if (agent === 'claude') {
      accounts.delete('openai')
    }
    if (!accounts.size) {
      return unavailable('account')
    }
    const listing = catalog.snapshot({ ...query, operation })
    if (listing.unavailable) {
      return unavailable(listing.unavailable.reason === 'notSignedIn' ? 'account' : 'host')
    }
    if (listing.origin === 'unknown') {
      return unavailable('model')
    }
    const choices = listing.models.flatMap((row) => {
      try {
        if (agent === 'claude') {
          return [route.parse({ agent, provider: 'anthropic', model: row.id, option: row.id })]
        }
        const { provider, modelId } = parsePiModelOptionId(row.id)
        return accounts.has(provider)
          ? [route.parse({ agent, provider, model: modelId, option: row.id })]
          : []
      } catch {
        return []
      }
    })
    if (!choices.length) {
      return unavailable('model')
    }
    requireThat(
      env.PATH && !env.OPENAI_BASE_URL && !env.OPENAI_API_BASE && !env.ANTHROPIC_BASE_URL,
      'unavailable'
    )
    const { command, prefixArgs } = await resolveStructuredAgentCommandAsync(agent, settings, {
      pathEnv: env.PATH,
      homePath: env.HOME
    })
    requireThat(isAbsolute(command) && !prefixArgs.length, 'unavailable')
    await access(resolveProviderExecPath(), constants.X_OK)
    await access(command, constants.X_OK)
    const stamp = key(
      'processing.agent',
      agent,
      choices,
      command,
      env.PATH,
      await agentModelCatalogInputStamp({
        command,
        cwd: process.cwd(),
        env: Object.fromEntries([...accounts.values()].map((name) => [name, env[name]]))
      })
    )
    check()
    return {
      choices,
      stamp,
      check,
      signal,
      execute: (input) =>
        agent === 'pi' ? executePi(command, env, input) : executeClaude(command, env, input)
    }
  } catch {
    context.check()
    return unavailable('host')
  }
}

export async function processingCapabilities(
  context: Pick<WorldContext, 'check'>
): Promise<Capability> {
  const routes = await Promise.all([resolveAgent(context, 'pi'), resolveAgent(context, 'claude')])
  context.check()
  const eligible = routes.filter((row) => !row.reason)
  if (!eligible.length) {
    return unavailable(routes.find((row) => row.reason === 'account')?.reason ?? 'model')
  }
  return {
    choices: eligible.flatMap((row) => row.choices),
    stamp: key(
      'processing.routes',
      eligible.map((row) => row.stamp)
    ),
    signal: AbortSignal.any(eligible.flatMap((row) => (row.signal ? [row.signal] : []))),
    check() {
      for (const row of eligible) {
        row.check?.()
      }
    },
    execute(input) {
      const capability = eligible.find((row) =>
        row.choices.some(
          (choice) =>
            choice.agent === input.route.agent &&
            choice.option === input.route.option &&
            choice.provider === input.route.provider &&
            choice.model === input.route.model
        )
      )
      requireThat(capability, 'unavailable')
      return capability.execute(input)
    }
  }
}
export const worldProcessor = createWorldProcessor(processingCapabilities, configurationLifetime)
