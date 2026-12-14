import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { getStructuredAgentSessionStatusFeed } from '@/runtime/native-chat/status/structured-agent-session-status-feed'
import { formatAgentTypeLabel } from '../../../../../shared/agent-status/presentation/agent-type-label'
import { unlistedModelLabel } from '../../../../../shared/agent-session/options/model-catalog/model-id-label'
import type { PortfolioTarget } from '../../../../../shared/portfolio/desktop'
import type {
  WorldProcessingPreference,
  WorldProcessingRoute,
  WorldProcessingState
} from '../../../../../shared/world-processing'
import { Badge } from '../../ui/badge'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue
} from '../../ui/select'
import type { ProcessingLabels } from './labels'

export function routeKey(route: WorldProcessingPreference) {
  return route ? JSON.stringify([route.agent ?? 'pi', route.provider, route.model]) : 'off'
}
export function routeName(route: WorldProcessingRoute) {
  const agent = formatAgentTypeLabel(route.agent ?? 'pi')
  const model = route.label || unlistedModelLabel(route.agent ?? 'pi', route.model)
  return `${agent} · ${model}`
}

function IsolationBadge({
  isolation,
  labels
}: {
  isolation: NonNullable<WorldProcessingRoute['isolation']>
  labels: ProcessingLabels
}) {
  return (
    <Badge variant={isolation === 'read-only-sandbox' ? 'warning' : 'outline'}>
      {isolation === 'read-only-sandbox' ? labels.isolationReadOnly : labels.isolationToolFree}
    </Badge>
  )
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
  disabled,
  compact = false
}: {
  labels: ProcessingLabels
  state: WorldProcessingState
  value: WorldProcessingPreference
  change: (value: WorldProcessingPreference) => void
  disabled: boolean
  compact?: boolean
}) {
  const { choices, preference } = state
  const lost = value && !choices.some((row) => routeKey(row) === routeKey(value))
  const grouped = useMemo(() => {
    const map = new Map<string, WorldProcessingRoute[]>()
    for (const row of choices) {
      const agent = row.agent ?? 'pi'
      const list = map.get(agent)
      if (list) {
        list.push(row)
      } else {
        map.set(agent, [row])
      }
    }
    return [...map.entries()]
  }, [choices])

  const activeRoute = value ?? preference
  return (
    <div className="min-w-0 space-y-2">
      {!compact && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 truncate text-xs text-foreground">
            {labels.current} · <bdi>{preference ? routeName(preference) : labels.off}</bdi>
          </p>
          {activeRoute?.isolation ? (
            <IsolationBadge isolation={activeRoute.isolation} labels={labels} />
          ) : null}
        </div>
      )}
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
          {grouped.map(([agent, items]) => (
            <SelectGroup key={agent}>
              <SelectLabel>{formatAgentTypeLabel(agent)}</SelectLabel>
              {items.map((route) => (
                <SelectItem
                  key={routeKey(route)}
                  value={routeKey(route)}
                  description={`${route.provider} · ${
                    route.isolation === 'read-only-sandbox'
                      ? labels.isolationReadOnly
                      : labels.isolationToolFree
                  }`}
                >
                  {route.label || unlistedModelLabel(route.agent ?? 'pi', route.model)}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
      {compact && activeRoute?.isolation ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <IsolationBadge isolation={activeRoute.isolation} labels={labels} />
        </div>
      ) : null}
      {activeRoute?.isolation === 'read-only-sandbox' ? (
        <p className="text-2xs leading-relaxed text-status-warning-text">
          {labels.isolationReadOnlyHint}
        </p>
      ) : null}
      {!compact && value && routeKey(value) !== routeKey(preference) && (
        <p className="text-xs text-muted-foreground">
          {labels.target} · <bdi>{routeName(value)}</bdi>
        </p>
      )}
      {!choices.length && state.status === 'disabled' && (
        <p className="text-2xs text-muted-foreground">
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
