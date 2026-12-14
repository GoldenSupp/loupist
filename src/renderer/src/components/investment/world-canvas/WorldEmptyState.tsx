import { Plus, Sparkles, Upload } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../ui/button'
import type { InvestmentModel } from '../investment-context'
import { SampleWorldGraphCard } from '../SampleWorkspacePreviews'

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

export function WorldEmptyState({
  model,
  viewMode,
  showDates,
  showRevisions,
  onOpenSources,
  onConnectSource
}: {
  model: InvestmentModel
  viewMode: 'graph' | 'list'
  showDates: boolean
  showRevisions: boolean
  onOpenSources: () => void
  onConnectSource: () => void
}): React.JSX.Element {
  const t = useTranslate()

  if (model.workspace.sampleEnabled) {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2 text-xs">
          <span className="text-muted-foreground">
            {t(
              'investment.worldCanvas.sampleBanner',
              'Showing sample preview until real data is imported.'
            )}
          </span>
          <div className="flex items-center gap-1.5">
            <Button type="button" size="xs" variant="outline" onClick={onOpenSources}>
              <Upload className="size-3.5" />
              {t('investment.worldCanvas.importData', 'Import data')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => model.actions.update({ sampleEnabled: false })}
            >
              {t('investment.worldCanvas.exitSample', 'Hide sample')}
            </Button>
          </div>
        </div>
        <SampleWorldGraphCard
          viewMode={viewMode === 'graph' ? 'graph' : 'cards'}
          showDates={showDates}
          showRevisions={showRevisions}
        />
      </div>
    )
  }

  return (
    <div
      data-world-empty="true"
      className="relative flex min-h-[360px] flex-col items-center justify-center overflow-hidden rounded-lg border border-border bg-card p-6 text-center text-xs"
    >
      <AmbientGraphBackdrop />
      <div className="relative z-10 flex max-w-md flex-col items-center gap-4 rounded-xl border border-border/80 bg-background/85 px-6 py-5 shadow-xs backdrop-blur-sm">
        <div className="space-y-1.5">
          <h2 className="text-sm font-medium text-foreground">
            {t('investment.worldCanvas.emptyTitle', 'No World entities yet')}
          </h2>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {t(
              'investment.knowledgeHub.emptyHint',
              'Build an entity graph in World, or connect Obsidian, Neo4j, or local documents.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="default"
            onClick={() => model.actions.update({ sampleEnabled: true })}
          >
            <Sparkles className="size-3.5" />
            {t('investment.loadSampleWorld', 'Load sample graph')}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={onConnectSource}>
            <Plus className="size-3.5" />
            {t('investment.sources.connectButton', 'Connect source')}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onOpenSources}>
            <Upload className="size-3.5" />
            {t('investment.worldCanvas.importCsvJson', 'Import CSV or JSON')}
          </Button>
        </div>
      </div>
    </div>
  )
}
