import { useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { AgentLaunchPickerDropdown } from '@/components/agent/AgentLaunchPickerDropdown'
import { AgentLaunchPickerTriggerLabel } from '@/components/agent/AgentLaunchPickerTriggerLabel'
import { useAgentPickerDraftScope } from '@/components/agent/agent-launch-picker-drafts'
import { AgentVariantIcon } from '@/components/agent/icons/AgentVariantIcon'
import { isTuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent-config'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import type {
  AgentPickerDraft,
  AgentPickerEntry
} from '../../../../../shared/agent-launch/picker/agent-launch-picker'
import { unlistedModelLabel } from '../../../../../shared/agent-session/options/model-catalog/model-id-label'
import { formatAgentTypeLabel } from '../../../../../shared/agent-status/presentation/agent-type-label'
import type {
  WorldProcessingPreference,
  WorldProcessingRoute,
  WorldProcessingState
} from '../../../../../shared/world-processing'
import { Button } from '../../ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover'
import type { ProcessingLabels } from './labels'

export function routeKey(route: WorldProcessingPreference): string {
  return route ? JSON.stringify([route.agent ?? 'pi', route.provider, route.model]) : 'off'
}

export function routeName(route: WorldProcessingRoute): string {
  const agent = formatAgentTypeLabel(route.agent ?? 'pi')
  const model = route.label || unlistedModelLabel(route.agent ?? 'pi', route.model)
  return `${agent} · ${model}`
}

function buildWorldModelPickerData(choices: readonly WorldProcessingRoute[]): {
  entries: AgentPickerEntry[]
  routeByKey: Map<string, WorldProcessingRoute>
} {
  const grouped = new Map<TuiAgent, WorldProcessingRoute[]>()
  const routeByKey = new Map<string, WorldProcessingRoute>()

  for (const row of choices) {
    const rawAgent = row.agent ?? 'pi'
    const agent: TuiAgent = isTuiAgent(rawAgent) ? rawAgent : 'pi'
    const list = grouped.get(agent)
    if (list) {
      list.push(row)
    } else {
      grouped.set(agent, [row])
    }
    routeByKey.set(routeKey(row), row)
  }

  const entries: AgentPickerEntry[] = [...grouped.entries()].map(([agent, routes]) => {
    const labelCounts = new Map<string, number>()
    for (const route of routes) {
      const label = route.label || unlistedModelLabel(route.agent ?? 'pi', route.model)
      labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1)
    }
    return {
      agent,
      label: formatAgentTypeLabel(agent),
      rows: [{ kind: 'cli', agent }],
      surfaces: ['terminal'],
      defaultSurface: 'terminal',
      terminal: {},
      structured: {},
      catalog: {
        origin: 'probe',
        fetchedAt: 0,
        models: routes.map((route) => {
          const label = route.label || unlistedModelLabel(route.agent ?? 'pi', route.model)
          const duplicateLabel = (labelCounts.get(label) ?? 0) > 1
          return {
            id: routeKey(route),
            label,
            isDefault: false,
            description: duplicateLabel ? route.provider : undefined,
            efforts: []
          }
        })
      },
      catalogRead: 'settled',
      coherentCatalog: true,
      textGeneration: {
        modelInArguments: false,
        effortInArguments: false,
        modelArgumentsUnrecognized: false,
        effortArgumentsUnrecognized: false,
        effortInModel: false,
        effortByModel: {}
      }
    }
  })

  return { entries, routeByKey }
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
}): React.JSX.Element {
  const { choices, preference } = state
  const [open, setOpen] = useState(false)
  const draftScope = useAgentPickerDraftScope(choices)
  const lost = Boolean(value && !choices.some((row) => routeKey(row) === routeKey(value)))
  const { entries, routeByKey } = useMemo(() => buildWorldModelPickerData(choices), [choices])

  const selectedAgentRaw = value?.agent ?? 'pi'
  const selectedAgent: TuiAgent | null =
    value && isTuiAgent(selectedAgentRaw) ? selectedAgentRaw : value ? 'pi' : null
  const pickerValue: AgentPickerDraft | undefined =
    value && selectedAgent
      ? {
          agent: selectedAgent,
          surface: 'terminal',
          choices: { model: routeKey(value) }
        }
      : undefined

  const triggerLabel = value ? formatAgentTypeLabel(value.agent ?? 'pi') : labels.off
  const triggerDetail = value
    ? value.label || unlistedModelLabel(value.agent ?? 'pi', value.model)
    : undefined

  return (
    <div className="min-w-0 space-y-2">
      {!compact && (
        <p className="min-w-0 truncate text-xs text-foreground">
          {labels.current} · <bdi>{preference ? routeName(preference) : labels.off}</bdi>
        </p>
      )}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size={compact ? 'xs' : 'sm'}
            disabled={disabled || (entries.length === 0 && !value)}
            aria-label={labels.choice}
            data-world-model-trigger="true"
            className="w-full min-w-0 justify-between"
          >
            <AgentLaunchPickerTriggerLabel
              icon={selectedAgent ? <AgentVariantIcon agent={selectedAgent} size={14} /> : null}
              label={triggerLabel}
              detail={triggerDetail}
              muted={!value}
            />
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          tone="panel"
          align="start"
          className="w-[min(26rem,var(--radix-popover-content-available-width))] overflow-hidden"
        >
          {open && (entries.length > 0 || value !== null) ? (
            <AgentLaunchPickerDropdown
              entries={entries}
              agent={selectedAgent}
              value={pickerValue}
              draftScope={draftScope}
              disabled={disabled}
              selectAgentOnTab
              browseOnTab
              variant="switcher"
              inPopover
              effortDefault={false}
              onPaneChange={() => {}}
              onClose={() => setOpen(false)}
              onPick={(_agent, draft) => {
                const pickedKey = draft?.choices.model
                if (!pickedKey) {
                  return
                }
                const chosen = routeByKey.get(pickedKey)
                if (chosen) {
                  change(chosen)
                  setOpen(false)
                }
              }}
              footer={
                <div className="shrink-0 border-t border-border p-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    className="w-full justify-start"
                    onClick={() => {
                      change(null)
                      setOpen(false)
                    }}
                  >
                    {labels.off}
                  </Button>
                </div>
              }
            />
          ) : null}
        </PopoverContent>
      </Popover>
      {lost ? <p className="text-2xs text-muted-foreground">{labels.model}</p> : null}
      {!compact && value && routeKey(value) !== routeKey(preference) && (
        <p className="text-xs text-muted-foreground">
          {labels.target} · <bdi>{routeName(value)}</bdi>
        </p>
      )}
      {!choices.length && (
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
