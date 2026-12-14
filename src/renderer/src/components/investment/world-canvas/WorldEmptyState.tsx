import { Database, Plus, Sparkles, Upload } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../ui/button'
import type { InvestmentModel } from '../investment-context'
import { SampleWorldGraphCard } from '../SampleWorkspacePreviews'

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
      className="space-y-3 rounded-lg border border-border bg-card p-5 text-xs"
    >
      <div className="flex items-start gap-3">
        <Database className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="space-y-1">
          <h2 className="text-sm font-medium text-foreground">
            {t('investment.worldCanvas.emptyTitle', 'No World entities yet')}
          </h2>
          <p className="text-muted-foreground">
            {t(
              'investment.knowledgeHub.emptyHint',
              'Build an entity graph in World, or connect Obsidian, Neo4j, or local documents.'
            )}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="default" onClick={onOpenSources}>
          <Upload className="size-3.5" />
          {t('investment.worldCanvas.importCsvJson', 'Import CSV or JSON')}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onConnectSource}>
          <Plus className="size-3.5" />
          {t('investment.sources.connectButton', 'Connect source')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => model.actions.update({ sampleEnabled: true })}
        >
          <Sparkles className="size-3.5" />
          {t('investment.loadSampleWorld', 'Load sample graph')}
        </Button>
      </div>
    </div>
  )
}
