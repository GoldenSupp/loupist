import { useEffect, useId, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { ChatKnowledgeState } from '../../../../shared/loupist/bridge'
import { Switch } from '../ui/switch'

export function ChatKnowledgeSettingsControl({
  workspace,
  compact = false
}: {
  workspace: string
  compact?: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const switchId = useId()
  const api = window.api?.loupist
  const selector = workspace ? `id:${workspace}` : ''
  const [state, setState] = useState<ChatKnowledgeState>()
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const read = api?.chatKnowledge
    if (!api || !read || !selector) {
      return
    }
    let mounted = true
    const refresh = () => {
      void read({ selector, action: 'get' })
        .then((next) => {
          if (mounted) {
            setState(next)
          }
        })
        .catch(() => {
          if (mounted) {
            setState(undefined)
          }
        })
    }
    refresh()
    const unsubscribe = api.subscribe((notice) => {
      if (notice.domain === 'knowledge' && notice.workspace === workspace) {
        refresh()
      }
    })
    return () => {
      mounted = false
      unsubscribe()
    }
  }, [api, selector, workspace])

  if (!api?.chatKnowledge || !selector || !state) {
    return null
  }

  const label = t('investment.knowledgeHub.chatKnowledgeLabel', 'Use Knowledge in chats')
  const hint = state.hasSources
    ? t(
        'investment.knowledgeHub.chatKnowledgeHint',
        'Chats can read and update World and Lens by default. Connected notes are read-only.'
      )
    : t(
        'investment.knowledgeHub.chatKnowledgeEmptyHint',
        'Chats can save findings directly to World and Lens. You can turn this off in each chat.'
      )

  const handleCheckedChange = (checked: boolean) => {
    const update = api.chatKnowledge
    if (!update || busy) {
      return
    }
    const previous = state
    setBusy(true)
    setState({
      ...state,
      workspaceDefault: checked,
      effective: state.sessionOverride ?? checked
    })
    void update({ selector, action: 'setWorkspaceDefault', enabled: checked })
      .then((next) => {
        setState(next)
      })
      .catch(() => {
        setState(previous)
      })
      .finally(() => {
        setBusy(false)
      })
  }

  return (
    <div data-chat-knowledge-settings="true" className="flex items-start justify-between gap-3">
      <label htmlFor={switchId} className="min-w-0 cursor-pointer space-y-0.5">
        <span
          className={
            compact
              ? 'block text-2xs font-medium text-foreground'
              : 'block font-medium text-foreground'
          }
        >
          {label}
        </span>
        <span className="block text-2xs text-muted-foreground">{hint}</span>
      </label>
      <Switch
        id={switchId}
        size={compact ? 'compact' : 'default'}
        checked={state.workspaceDefault}
        disabled={busy}
        onCheckedChange={handleCheckedChange}
        aria-label={label}
      />
    </div>
  )
}
