import { useRef, useState } from 'react'
import { MessagesSquare, NotebookPen, Upload } from 'lucide-react'
import { toast } from 'sonner'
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

async function connectStarterFolder(
  workspace: string
): Promise<'connected' | 'cancelled' | 'fallback'> {
  const api = window.api?.loupist
  if (!api) {
    return 'fallback'
  }
  try {
    const result = await api.knowledge({
      selector: `id:${workspace}`,
      action: 'connect',
      preset: 'obsidian',
      requestId: createNonSecureContextUuid()
    })
    return result &&
      typeof result === 'object' &&
      'status' in result &&
      result.status === 'connected'
      ? 'connected'
      : 'cancelled'
  } catch {
    return 'fallback'
  }
}

async function ingestStarterFile(
  workspace: string,
  file: File
): Promise<'committed' | 'incomplete' | 'failed'> {
  const api = window.api?.loupist
  if (!api || file.size > 1048576) {
    return 'failed'
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      await file.arrayBuffer()
    )
    const result = await api.knowledge({
      selector: `id:${workspace}`,
      action: 'ingest',
      input: text,
      requestId: createNonSecureContextUuid()
    })
    return result &&
      typeof result === 'object' &&
      'status' in result &&
      result.status === 'committed'
      ? 'committed'
      : 'incomplete'
  } catch {
    return 'failed'
  }
}

export function WorldEmptyState({
  model,
  onRefresh,
  onOpenSources,
  onConnectSource
}: {
  model: InvestmentModel
  onRefresh: () => void
  onOpenSources: () => void
  onConnectSource: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const fileInputRef = useRef<HTMLInputElement>(null)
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
      try {
        const detected = await loadDetectedAgentsForWorktree(state, model.scope.workspace)
        agent = detected[0] ?? null
      } catch {
        agent = null
      }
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

  const handleConnectFolder = async (): Promise<void> => {
    if (model.scope.host !== 'local') {
      onConnectSource()
      return
    }
    setBusy(true)
    const status = await connectStarterFolder(model.scope.workspace)
    setBusy(false)
    if (status === 'connected') {
      toast.success(
        t('investment.worldCanvas.folderConnectedToast', 'Folder connected in read-only mode.')
      )
      onOpenSources()
    } else if (status === 'fallback') {
      onConnectSource()
    }
  }

  const handleImportFile = async (file: File): Promise<void> => {
    if (model.scope.host !== 'local' || !window.api?.loupist) {
      onOpenSources()
      return
    }
    setBusy(true)
    const outcome = await ingestStarterFile(model.scope.workspace, file)
    setBusy(false)
    if (outcome === 'committed') {
      toast.success(t('investment.import.committedToast', 'Imported data into World.'))
      onRefresh()
    } else if (outcome === 'incomplete') {
      toast.info(
        t('investment.import.reviewNeededToast', 'Some rows need review before saving to World.')
      )
      onOpenSources()
    } else {
      toast.error(
        t('investment.worldCanvas.importFailedToast', 'Could not import this file into World.')
      )
    }
  }

  return (
    <div
      data-world-empty="true"
      className="relative flex min-h-[360px] flex-col items-center justify-center overflow-hidden rounded-lg border border-border bg-card p-6 text-center text-xs"
    >
      <AmbientGraphBackdrop />
      <input
        ref={fileInputRef}
        hidden
        type="file"
        accept=".csv,.json"
        disabled={busy}
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) {
            void handleImportFile(file)
          }
        }}
      />
      <div className="relative z-10 flex w-full max-w-2xl flex-col items-center gap-5 rounded-xl border border-border/80 bg-background/90 px-6 py-6 shadow-xs backdrop-blur-sm">
        <div className="space-y-1.5">
          <h2 className="text-sm font-semibold text-foreground">
            {t('investment.worldCanvas.emptyTitle', 'Start building your World graph')}
          </h2>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {t(
              'investment.worldCanvas.emptySummary',
              'Research with an agent or add files to build your World graph automatically and compare metrics in Lens.'
            )}
          </p>
        </div>

        <div className="grid w-full grid-cols-1 gap-2.5 text-left @md:grid-cols-3">
          <button
            type="button"
            data-world-starter="agent"
            disabled={busy}
            onClick={() => void handleStartAgent()}
            className="flex flex-col gap-1.5 rounded-lg border border-border bg-card p-3.5 text-left transition-colors hover:border-ring/50 hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            <MessagesSquare className="size-4 text-foreground" />
            <span className="font-medium text-foreground">
              {t('investment.worldCanvas.starterAgentTitle', 'Research with an agent')}
            </span>
            <span className="text-2xs leading-relaxed text-muted-foreground">
              {t(
                'investment.worldCanvas.starterAgentDesc',
                'Discuss companies, supply chains, or filings and accumulate entities automatically.'
              )}
            </span>
          </button>

          <button
            type="button"
            data-world-starter="folder"
            disabled={busy}
            onClick={() => void handleConnectFolder()}
            className="flex flex-col gap-1.5 rounded-lg border border-border bg-card p-3.5 text-left transition-colors hover:border-ring/50 hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            <NotebookPen className="size-4 text-foreground" />
            <span className="font-medium text-foreground">
              {t('investment.worldCanvas.starterFolderTitle', 'Connect Obsidian or folder')}
            </span>
            <span className="text-2xs leading-relaxed text-muted-foreground">
              {t(
                'investment.worldCanvas.starterFolderDesc',
                'Mount Markdown research notes as a read-only knowledge source.'
              )}
            </span>
          </button>

          <button
            type="button"
            data-world-starter="import"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="flex flex-col gap-1.5 rounded-lg border border-border bg-card p-3.5 text-left transition-colors hover:border-ring/50 hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            <Upload className="size-4 text-foreground" />
            <span className="font-medium text-foreground">
              {t('investment.worldCanvas.starterImportTitle', 'Import CSV or JSON')}
            </span>
            <span className="text-2xs leading-relaxed text-muted-foreground">
              {t(
                'investment.worldCanvas.starterImportDesc',
                'Load financial tables, filings, or structured notes directly into World.'
              )}
            </span>
          </button>
        </div>
      </div>
    </div>
  )
}
