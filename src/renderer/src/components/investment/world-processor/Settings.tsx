import { useCallback, useSyncExternalStore } from 'react'
import { getStructuredAgentSessionStatusFeed } from '@/runtime/native-chat/status/structured-agent-session-status-feed'
import { formatAgentTypeLabel } from '../../../../../shared/agent-status/presentation/agent-type-label'
import { unlistedModelLabel } from '../../../../../shared/agent-session/options/model-catalog/model-id-label'
import type { PortfolioTarget } from '../../../../../shared/portfolio/desktop'
import type {
  WorldProcessingPreference,
  WorldProcessingRoute,
  WorldProcessingState
} from '../../../../../shared/world-processing'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select'
import type { ProcessingLabels } from './labels'

export function routeKey(route: WorldProcessingPreference) {
  return route ? JSON.stringify([route.agent ?? 'pi', route.provider, route.model]) : 'off'
}
export function routeName(route: WorldProcessingRoute) {
  return [route.agent ?? 'pi', route.provider, route.model].join(' · ')
}

export function Conversation({
  target,
  labels
}: {
  target: PortfolioTarget
  labels: ProcessingLabels
}) {
  const { sessionId, agent, workspace } = target
  const feed = getStructuredAgentSessionStatusFeed({ kind: 'local' })
  const subscribe = useCallback(
    (notify: () => void) => feed.subscribeSession(sessionId, notify),
    [feed, sessionId]
  )
  const model = useSyncExternalStore(subscribe, () => {
    const row = feed.getSnapshot().get(sessionId)
    return row?.sessionId === sessionId &&
      row.agent === agent &&
      row.workspaceId === workspace &&
      feed.getSessionObservation(sessionId) === 'live'
      ? row.model
      : undefined
  })
  return (
    <div className="space-y-1">
      <p>
        {labels.chat} · {formatAgentTypeLabel(agent)} · <bdi>{model || labels.missing}</bdi>
      </p>
      <p className="text-xs text-muted-foreground">{labels.separate}</p>
    </div>
  )
}

export function ModelChoice({
  labels,
  state,
  value,
  change,
  disabled
}: {
  labels: ProcessingLabels
  state: WorldProcessingState
  value: WorldProcessingPreference
  change: (value: WorldProcessingPreference) => void
  disabled: boolean
}) {
  const { choices, preference } = state
  const lost = value && !choices.some((row) => routeKey(row) === routeKey(value))
  return (
    <div className="min-w-0 space-y-2">
      <p>
        {labels.current} · <bdi>{preference ? routeName(preference) : labels.off}</bdi>
      </p>
      <Select
        disabled={disabled}
        value={routeKey(value)}
        onValueChange={(key) => {
          if (key === 'off') {
            change(null)
            return
          }
          const choice = choices.find((row) => routeKey(row) === key)
          if (choice) {
            change(choice)
          }
        }}
      >
        <SelectTrigger aria-label={labels.choice} className="w-full min-w-0" size="sm">
          <SelectValue>
            <span className="truncate">{value ? routeName(value) : labels.off}</span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent
          position="popper"
          className="w-(--radix-select-trigger-width) max-w-(--radix-select-content-available-width) wrap-anywhere"
        >
          <SelectItem value="off">{labels.off}</SelectItem>
          {lost && (
            <SelectItem disabled value={routeKey(value)}>
              {routeName(value)}
            </SelectItem>
          )}
          {choices.map((route) => (
            <SelectItem
              key={routeKey(route)}
              value={routeKey(route)}
              description={routeName(route)}
            >
              {unlistedModelLabel(route.agent ?? 'pi', route.model)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {value && routeKey(value) !== routeKey(preference) && (
        <p className="text-xs text-muted-foreground">
          {labels.target} · <bdi>{routeName(value)}</bdi>
        </p>
      )}
      {!choices.length && state.status === 'disabled' && (
        <p className="text-xs text-muted-foreground">
          {state.reason === 'account'
            ? labels.account
            : state.reason === 'model'
              ? labels.noModel
              : state.reason === 'host'
                ? labels.unavailable
                : labels.empty}
        </p>
      )}
    </div>
  )
}
