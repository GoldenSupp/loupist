import { useEffect, useEffectEvent, useState } from 'react'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import type {
  WorldProcessingPreference,
  WorldProcessingState
} from '../../../../../shared/world-processing'
import { WorldSetup } from '../WorldSetup'
import { useProcessingLabels } from './labels'
import { ModelChoice, routeKey } from './Settings'

function isWorldProcessingState(value: unknown): value is WorldProcessingState {
  return (
    typeof value === 'object' &&
    value !== null &&
    'choices' in value &&
    Array.isArray(value.choices) &&
    'preference' in value &&
    'status' in value
  )
}

export function WorldProcessingSettingsControl({
  workspace,
  compact = false,
  onPreferenceChange
}: {
  workspace: string
  compact?: boolean
  onPreferenceChange?: (preference: WorldProcessingPreference) => void
}): React.JSX.Element | null {
  const labels = useProcessingLabels()
  const api = window.api?.loupist
  const selector = workspace ? `id:${workspace}` : ''
  const [state, setState] = useState<WorldProcessingState>()
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const notifyPreferenceChange = useEffectEvent((preference: WorldProcessingPreference) => {
    onPreferenceChange?.(preference)
  })

  useEffect(() => {
    if (!api || !selector) {
      return
    }
    let mounted = true
    let latest: string
    setState(undefined)
    const refresh = () => {
      const request = createNonSecureContextUuid()
      latest = request
      void api
        .knowledge({
          selector,
          action: 'world',
          verb: 'models',
          requestId: request
        })
        .then((next) => {
          if (!mounted || latest !== request) {
            return
          }
          setState(next)
          setNote('')
          notifyPreferenceChange(next.preference)
        })
        .catch(() => {
          if (mounted && latest === request) {
            setState({
              world: 'unavailable',
              revision: '',
              choices: [],
              preference: null,
              status: 'unavailable'
            })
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

  if (!api || !selector || !state) {
    return null
  }

  if (state.world && state.world !== 'ready' && state.world !== 'empty') {
    return <WorldSetup key={workspace} workspace={workspace} state={state.world} />
  }

  const handleChange = (next: WorldProcessingPreference) => {
    if (routeKey(next) === routeKey(state.preference)) {
      return
    }
    setBusy(true)
    setNote('')
    void api
      .knowledge({
        selector,
        action: 'world',
        verb: 'configure',
        agent: next?.agent ?? 'off',
        model: next?.option ?? next?.model ?? 'off',
        requestId: createNonSecureContextUuid()
      })
      .then((updated) => {
        if (isWorldProcessingState(updated)) {
          setState(updated)
          onPreferenceChange?.(updated.preference)
        }
      })
      .catch((error: unknown) => {
        const msg = error instanceof Error ? error.message.trim() : ''
        setNote(/(?:^|:\s*)unavailable\s*$/.test(msg) ? labels.unprovisionedHint : labels.stale)
      })
      .finally(() => {
        setBusy(false)
      })
  }

  return (
    <div data-world-processing-settings="true" className="min-w-0 space-y-2">
      <div className="space-y-0.5">
        <p
          className={
            compact ? 'text-2xs font-medium text-muted-foreground' : 'font-medium text-foreground'
          }
        >
          {labels.sectionTitle}
        </p>
        {!compact && <p className="text-2xs text-muted-foreground">{labels.sectionHint}</p>}
      </div>
      <ModelChoice
        labels={labels}
        state={state}
        value={state.preference}
        change={handleChange}
        disabled={busy}
        compact={compact}
      />
      {note ? <p className="text-2xs text-muted-foreground">{note}</p> : null}
    </div>
  )
}
