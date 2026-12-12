import { isNativeLocalLocation } from '../../../shared/execution-host/execution-host'
import { isOrcaSessionId } from '../../../shared/agent-session/identity/orca-session-address'
import { parseWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import type { CodexSession } from '../../codex/structured/session-lifecycle/codex-structured-session-state'
import type { StructuredAgentSessionAcquireInput } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { mainProcessState as state } from '../../startup/main-process-state'
import { projectAssignment, readLocalProjectOwner } from '../portfolio/local-project-owner'
import { currentSetup } from '../view-settings/host'

export function requireSetup(ok: unknown): asserts ok {
  if (!ok) {
    throw new Error('Private view settings unavailable')
  }
}

// The offer is bound before thread/start. Reopening a form cannot retarget a running thread.
export function setupAudience(input: StructuredAgentSessionAcquireInput) {
  const { sessionId, workspaceId: workspace, agent } = input.identity
  const { fence } = input
  const location = input.launch?.location
  const host = getStructuredAgentSessionHost()
  const runtime = state.core.runtime
  const store = state.store
  const active = state.activeOrcaProfile
  requireSetup(
    host &&
      runtime &&
      store &&
      active?.profile.kind === 'local' &&
      location &&
      isNativeLocalLocation(location) &&
      location.workspaceId === workspace &&
      agent === 'codex' &&
      isOrcaSessionId(sessionId) &&
      !sessionId.startsWith('bot-group-')
  )
  const key = parseWorkspaceKey(workspace)
  const initial = host.deps.store.getRecord(sessionId)
  requireSetup(initial && initial.provider === agent && initial.lease.runtimeFence === fence)
  const createdAt = initial.createdAt

  function binding() {
    requireSetup(runtime && store && location)
    const bots = store.getBots().filter((b) => b.chatSessionId === sessionId)
    const project = projectAssignment(runtime, sessionId, location)
    if (project) {
      const { projectId } = project
      const proof = readLocalProjectOwner(runtime, { sessionId, workspace, projectId })
      requireSetup(!bots.length && proof)
      return { kind: 'project', id: projectId, proof } as const
    }
    const bot = bots[0]
    requireSetup(
      bots.length === 1 &&
        key?.type === 'folder' &&
        location.workspaceKind === 'folder' &&
        bot.hostId === 'local' &&
        !bot.projectId &&
        !bot.shareViewer &&
        bot.folderWorkspaceId === key.folderWorkspaceId
    )
    const folder = store.getFolderWorkspace(key.folderWorkspaceId)
    requireSetup(
      folder && !folder.projectId && !folder.botOwner && !folder.isArchived && !folder.orcadRetained
    )
    return {
      kind: 'bot',
      id: bot.id,
      proof: JSON.stringify([
        bot.createdAt,
        folder.createdAt,
        folder.projectGroupId,
        folder.folderPath
      ])
    } as const
  }
  const expected = binding()

  return (session: CodexSession, turnId: string) => {
    const form = currentSetup()
    requireSetup(form)
    const { owner, target, window } = form
    function check() {
      requireSetup(
        form &&
          currentSetup() === form &&
          !form.signal.aborted &&
          window.isFocused() &&
          state.activeOrcaProfile === active &&
          state.store === store &&
          state.core.runtime === runtime &&
          host &&
          getStructuredAgentSessionHost() === host &&
          !session.ended &&
          !session.orcaClose &&
          !session.connection.closed &&
          !session.readOnly &&
          !session.ephemeral &&
          session.fence === fence &&
          session.activeTurnIds?.has(turnId) &&
          !session.abortedTurnIds?.has(turnId)
      )
      const record = host.deps.store.getRecord(sessionId)
      const link = record?.providerHandleChain.at(-1)
      requireSetup(
        record &&
          record.sessionId === sessionId &&
          record.provider === agent &&
          record.createdAt === createdAt &&
          record.location.workspaceId === workspace &&
          record.location.workspaceKind === location?.workspaceKind &&
          isNativeLocalLocation(record.location) &&
          record.lease.runtimeFence === fence &&
          !record.lease.unreconciled &&
          record.lease.claimStatus === 'live' &&
          link &&
          record.lease.provenHandleLinkId === link.linkId &&
          link.mintedAtFence === fence &&
          link.handle.agent === agent &&
          link.handle.transport === 'codex-app-server' &&
          link.handle.nativeId === session.threadId &&
          target.agent === agent &&
          target.sessionId === sessionId &&
          target.workspace === workspace &&
          owner.kind === expected.kind &&
          owner.id === expected.id &&
          owner.kind === target.kind &&
          target.owner ===
            (owner.kind === 'bot' ? owner.id : JSON.stringify(['project', owner.id])) &&
          owner.draftKey === JSON.stringify([workspace, target.instance, sessionId]) &&
          JSON.stringify(binding()) === JSON.stringify(expected)
      )
    }
    check()
    return { form, check }
  }
}
