import { useState } from 'react'
import { MessagesSquare } from 'lucide-react'
import { Button } from '../../ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { loadDetectedAgentsForWorktree } from '@/lib/agent-session/launch/inventory/agent-detection-target-inventory'
import { launchAgentInNewTabWithOutcome } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab'
import { useAppStore } from '@/store'
import { isTuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent-config'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import type { InvestmentModel } from '../investment-context'

function AmbientGraphBackdrop(): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 640 320"
      className="pointer-events-none absolute inset-0 size-full opacity-55"
      preserveAspectRatio="xMidYMid slice"
    >
      <g className="stroke-border" strokeWidth={1} fill="none">
        <path d="M125 90 Q220 55 315 110" />
        <path d="M315 110 Q425 75 515 130" />
        <path d="M165 225 Q245 170 315 110" />
        <path d="M315 110 Q345 190 435 235" />
        <path d="M435 235 Q490 190 515 130" />
        <path d="M125 90 Q135 160 165 225" strokeDasharray="3 4" />
      </g>
      <g className="fill-card stroke-border" strokeWidth={1.25}>
        <circle cx={125} cy={90} r={14} />
        <circle cx={315} cy={110} r={22} />
        <circle cx={515} cy={130} r={16} />
        <circle cx={165} cy={225} r={13} />
        <circle cx={435} cy={235} r={17} />
      </g>
      <circle
        cx={315}
        cy={110}
        r={30}
        fill="none"
        className="stroke-border"
        strokeWidth={1}
        strokeDasharray="4 4"
      />
      <g className="fill-muted-foreground/45">
        <circle cx={125} cy={90} r={3} />
        <circle cx={315} cy={110} r={5} />
        <circle cx={515} cy={130} r={3.5} />
        <circle cx={165} cy={225} r={3} />
        <circle cx={435} cy={235} r={3.5} />
      </g>
    </svg>
  )
}

export function WorldEmptyState({ model }: { model: InvestmentModel }): React.JSX.Element {
  const t = useTranslate()
  const [busy, setBusy] = useState(false)

  const handleStartAgent = async (): Promise<void> => {
    if (model.sessions[0]) {
      model.returnTo(model.sessions[0].id)
      return
    }
    const state = useAppStore.getState()
    const defaultAgent = state.settings?.defaultTuiAgent
    let agent =
      defaultAgent && defaultAgent !== 'blank' && isTuiAgent(defaultAgent) ? defaultAgent : null
    if (!agent && model.scope.host === 'local') {
      setBusy(true)
      try {
        const detected = await loadDetectedAgentsForWorktree(state, model.scope.workspace)
        agent = detected[0] ?? null
      } catch {
        agent = null
      }
      setBusy(false)
    }
    if (agent) {
      launchAgentInNewTabWithOutcome({
        requestId: createNonSecureContextUuid(),
        agent,
        worktreeId: model.scope.workspace,
        preferredSurface: 'chat'
      })
      return
    }
    state.openSettingsTarget({ pane: 'agents', repoId: null })
    state.openSettingsPage()
  }

  return (
    <div
      data-world-empty="true"
      className="relative flex min-h-[360px] flex-col items-center justify-center overflow-hidden rounded-lg border border-border bg-card p-6 text-center text-xs"
    >
      <AmbientGraphBackdrop />
      <div className="relative flex flex-col items-center gap-4 rounded-xl bg-card/90 p-4">
        <p className="text-balance break-keep text-xs leading-relaxed text-card-foreground">
          {t(
            'investment.worldCanvas.emptySummary',
            'Research with an agent in chat or share files and notes. World automatically adds companies, supply chains, and figures to your graph for comparison in Lens.'
          )}
        </p>
        <Button
          type="button"
          data-world-starter="agent"
          disabled={busy}
          onClick={() => void handleStartAgent()}
        >
          <MessagesSquare />
          {t('investment.worldCanvas.starterAgentTitle', 'Start research with an agent')}
        </Button>
      </div>
    </div>
  )
}
