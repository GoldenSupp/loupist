import { isMainWindow } from '@/lib/workspace/ownership/window-ownership-identity'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { useWorkspaceAgent } from '@/components/bots/bot-workspace'
import { findIndexedFolderWorkspaceOwner } from '@/lib/workspace/ownership/worktree-runtime-owner-index'
import { selectFolderWorkspaces } from '@/store/workspaces/catalog/workspace-record-fields'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../../shared/execution-host/execution-host'
import type { ChatKnowledgeState } from '../../../../../../shared/loupist/bridge'
import { parseWorkspaceKey } from '../../../../../../shared/workspace/identity/workspace-scope'
import type { NativeChatStructuredComposerTransport } from '../submit/native-chat-structured-composer-transport'

export type NativeChatKnowledgeToggleControl = {
  enabled: boolean
  busy: boolean
  toggle: () => void
}

export function useNativeChatKnowledgeToggle(
  structuredTransport: NativeChatStructuredComposerTransport | undefined,
  disabled: boolean
): NativeChatKnowledgeToggleControl | null {
  const isLocal = structuredTransport?.runtime === 'local'
  const worktreeId = isLocal ? (structuredTransport.worktreeId ?? null) : null
  const sessionId = isLocal ? (structuredTransport.sessionId ?? null) : null
  const botAgent = useWorkspaceAgent(worktreeId, LOCAL_EXECUTION_HOST_ID)
  const folderBotOwned = useAppStoreFields(['folderWorkspaces'], (state) => {
    const scope = worktreeId ? parseWorkspaceKey(worktreeId) : null
    if (scope?.type !== 'folder') {
      return false
    }
    const folder = findIndexedFolderWorkspaceOwner(
      selectFolderWorkspaces(state),
      scope.folderWorkspaceId,
      LOCAL_EXECUTION_HOST_ID
    )
    return Boolean(folder?.botOwner)
  })

  const eligible =
    !disabled &&
    isMainWindow() &&
    isLocal &&
    Boolean(worktreeId) &&
    Boolean(sessionId) &&
    (!botAgent || (botAgent.isOwnWorkspace && !botAgent.agent.shareViewer)) &&
    !folderBotOwned &&
    Boolean(window.api?.loupist?.chatKnowledge)

  const [state, setState] = useState<ChatKnowledgeState | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const api = window.api?.loupist
    const read = api?.chatKnowledge
    if (!eligible || !api || !read || !worktreeId || !sessionId) {
      setState(null)
      return
    }
    let mounted = true
    const selector = `id:${worktreeId}`
    const refresh = () => {
      void read({ selector, action: 'get', sessionId })
        .then((next) => {
          if (mounted) {
            setState(next)
          }
        })
        .catch(() => {
          if (mounted) {
            setState(null)
          }
        })
    }
    refresh()
    const unsubscribe = api.subscribe((notice) => {
      if (notice.domain === 'knowledge' && notice.workspace === worktreeId) {
        refresh()
      }
    })
    return () => {
      mounted = false
      unsubscribe()
    }
  }, [eligible, sessionId, worktreeId])

  const toggle = useCallback(() => {
    const update = window.api?.loupist?.chatKnowledge
    if (!eligible || !update || !worktreeId || !sessionId || !state || busy) {
      return
    }
    const nextEnabled = !state.effective
    const nextOverride = nextEnabled === state.workspaceDefault ? null : nextEnabled
    const previous = state
    setBusy(true)
    setState({ ...state, sessionOverride: nextOverride, effective: nextEnabled })
    void update({
      selector: `id:${worktreeId}`,
      action: 'setSessionOverride',
      sessionId,
      enabled: nextOverride
    })
      .then((next) => {
        setState(next)
      })
      .catch(() => {
        setState(previous)
      })
      .finally(() => {
        setBusy(false)
      })
  }, [busy, eligible, sessionId, state, worktreeId])

  return useMemo(() => {
    if (!eligible || !state) {
      return null
    }
    return {
      enabled: state.effective,
      busy,
      toggle
    }
  }, [busy, eligible, state, toggle])
}
