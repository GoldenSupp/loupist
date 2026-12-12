import { botToolsEpoch } from '../../bots/bot-tools-revision'
import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import type { SessionLaunchedTools } from '../../mcp-servers/session-mcp-launch'
import type { SessionMcpTools } from '../../mcp-servers/session-mcp-tools'
import type { ObsidianSessionContext } from './session'

type Guard = () => boolean
type Candidate = {
  context: ObsidianSessionContext
  record: AgentSessionRecord
  directory: string
  spawnToken: string
  offer: SessionMcpTools
  current: Guard
}
export type DesktopLaunch = Candidate & { ended: AbortSignal }

const verified = new WeakMap<Guard, (record: AgentSessionRecord, token: string) => boolean>()
const offers = new WeakMap<SessionMcpTools, Candidate>()
const deliveries = new WeakMap<ReadonlySet<string>, DesktopLaunch>()

// Only a successful, empty, non-bot host snapshot can carry this desktop-only capability.
export function rememberDesktopSnapshot(
  current: Guard | undefined,
  token: string | undefined,
  launched: SessionLaunchedTools | null,
  lookup: (id: string) => SessionLaunchedTools | undefined
) {
  const host = launched?.host
  if (!current || !token || !host || launched.bot || Object.keys(host.digests).length) {
    return
  }
  const {
    epoch,
    folder,
    agent,
    workspace: { key }
  } = host
  verified.set(
    current,
    (record, spawn) =>
      spawn === token &&
      agent === record.provider &&
      key === record.location.workspaceId &&
      lookup(record.sessionId) === launched &&
      botToolsEpoch(folder) === epoch &&
      current()
  )
}

export function stageDesktopLaunch(
  context: ObsidianSessionContext,
  record: AgentSessionRecord,
  directory: string,
  spawnToken: string,
  offer: SessionMcpTools,
  guard: Guard
) {
  const verify = verified.get(guard)
  verified.delete(guard)
  if (
    !verify ||
    record.location.workspaceKind !== 'folder' ||
    offer.botId !== null ||
    offer.servers.length ||
    offer.hostNames.size ||
    !verify(record, spawnToken)
  ) {
    return
  }
  offers.set(offer, {
    context: { deps: context.deps, store: context.store },
    record,
    directory,
    spawnToken,
    offer,
    current: () => verify(record, spawnToken)
  })
}

export function takeDesktopLaunch(offer: SessionMcpTools) {
  const candidate = offers.get(offer)
  offers.delete(offer)
  if (!candidate) {
    return
  }
  return () => publishDesktopLaunch(candidate)
}

function publishDesktopLaunch(candidate: Candidate) {
  const { offer } = candidate
  if (!candidate.current()) {
    return
  }
  const controller = new AbortController()
  deliveries.set(offer.hostNames, { ...candidate, ended: controller.signal })
  controller.signal.addEventListener('abort', () => deliveries.delete(offer.hostNames), {
    once: true
  })
  return controller
}

export function desktopLaunchFor(receipt: ReadonlySet<string> | 'ignored' | undefined) {
  if (!receipt || receipt === 'ignored' || receipt.size) {
    return
  }
  const launch = deliveries.get(receipt)
  return launch && !launch.ended.aborted && launch.current() ? launch : undefined
}
