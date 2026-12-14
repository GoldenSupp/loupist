import { toast } from 'sonner'
import { useEffect, useReducer, useState } from 'react'
import { ChevronRight, Pin, Plus, Settings2 } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import type { InvestmentModel } from './investment-context'
import { viewLabels } from './investment-labels'
import type { Citation } from './investment-state'
import {
  DEFAULT_KNOWLEDGE_PREFS,
  KNOWLEDGE_PREFS_KEY,
  useInvestmentViewPrefs
} from './investment-view-prefs'
import { PublishedGraph } from './knowledge-graph/PublishedGraph'
import { KnowledgeSourcesPanel } from './KnowledgeSourcesPanel'
import { Cite } from './SessionChoices'
import { WorkspaceResearch } from './WorkspaceResearch'
import { WorldEditor } from './world-editor/WorldEditor'
import { routeName } from './world-processor/Settings'
import { WorldProcessingSettingsControl } from './world-processor/WorldProcessingSettingsControl'
import { WorldExplorer } from './world-canvas/WorldExplorer'
import type { WorldProcessingPreference } from '../../../../shared/world-processing'
import {
  INITIAL_WORLD_EXPLORER_STATE,
  worldExplorerReducer
} from './world-canvas/world-explorer-state'
import type { LensComparisonSeed } from './world-canvas/WorldInspectorPanel'
import { LensWorkspace } from './LensWorkspace'

export type KnowledgeHubTab = 'world' | 'lens' | 'sources' | 'custom'

export function KnowledgeHub({
  model,
  initialTab = 'world',
  paneTabId
}: {
  model: InvestmentModel
  initialTab?: KnowledgeHubTab
  paneTabId?: string
}): React.JSX.Element {
  const t = useTranslate()
  const labels = viewLabels(t)
  const [tab, setTab] = useState<KnowledgeHubTab>(initialTab)
  useEffect(() => {
    if (model.scope.host !== 'local') {
      return
    }
    return window.api?.loupist?.subscribe((notice) => {
      if (notice.workspace === model.scope.workspace && notice.lensAlert) {
        toast.warning(t('investment.lens.alerts', 'Falsifier alerts'), {
          id: `lens-${notice.workspace}`,
          action: { label: labels.lens, onClick: () => setTab('lens') }
        })
      }
    })
  }, [model.scope.host, model.scope.workspace, labels.lens, t])
  const [prefs, setPrefs] = useInvestmentViewPrefs(KNOWLEDGE_PREFS_KEY, DEFAULT_KNOWLEDGE_PREFS)
  const [recordsOpen, setRecordsOpen] = useState(false)
  const [openConnectOnSources, setOpenConnectOnSources] = useState(false)
  const [lensSeed, setLensSeed] = useState<LensComparisonSeed | null>(null)
  const [worldState, dispatchWorld] = useReducer(worldExplorerReducer, INITIAL_WORLD_EXPLORER_STATE)
  const [processingModel, setProcessingModel] = useState<WorldProcessingPreference>(null)

  const { current, history, actions } = model
  const activeView = tab === 'lens' ? 'lens' : tab === 'custom' ? 'custom' : 'world'
  const field = current?.[activeView]
  const revisionNumber = field?.text ? history.length : model.registered?.revision || history.length

  const citation: Citation = {
    sourceId: model.scope.owner,
    objectId: activeView,
    source: model.scope.title,
    object: activeView === 'custom' ? current?.customName || labels.custom : labels[activeView],
    revision: `v${revisionNumber}`,
    location: t('investment.criteria', 'Research definition'),
    excerpt: field?.text ?? ''
  }

  return (
    <section className="min-w-0 space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-base font-semibold tracking-tight text-foreground">
            {t('investment.knowledgeHeading', 'Knowledge')}
          </h1>
          <div
            role="tablist"
            aria-label={t('investment.knowledgeHub.engineTabs', 'Knowledge engines and sources')}
            className="inline-flex rounded-md border border-border bg-muted/40 p-0.5"
          >
            {(['world', 'lens', 'sources'] as const).map((item) => {
              const selected = tab === item
              const label =
                item === 'world'
                  ? labels.world
                  : item === 'lens'
                    ? labels.lens
                    : t('investment.sources.tab', 'Sources')
              return (
                <button
                  key={item}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => {
                    setTab(item)
                    setOpenConnectOnSources(false)
                  }}
                  className={
                    selected
                      ? 'rounded-sm bg-background px-2.5 py-1 text-xs font-medium text-foreground shadow-xs'
                      : 'rounded-sm px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground'
                  }
                >
                  {label}
                </button>
              )
            })}
            {tab === 'custom' || current?.custom.enabled ? (
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'custom'}
                onClick={() => setTab('custom')}
                className={
                  tab === 'custom'
                    ? 'rounded-sm bg-background px-2.5 py-1 text-xs font-medium text-foreground shadow-xs'
                    : 'rounded-sm px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground'
                }
              >
                {current?.customName || labels.custom}
              </button>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {tab !== 'sources' ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setOpenConnectOnSources(true)
                setTab('sources')
              }}
            >
              <Plus className="size-3.5" />
              {t('investment.sources.connectButton', 'Connect source')}
            </Button>
          ) : null}

          <Popover>
            <PopoverTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={t('investment.viewOptions', 'View options')}
                title={t('investment.viewOptions', 'View options')}
              >
                <Settings2 className="size-3.5" />
                {processingModel ? (
                  <span className="hidden max-w-36 truncate text-2xs font-normal text-muted-foreground @lg:inline">
                    {routeName(processingModel)}
                  </span>
                ) : null}
              </Button>
            </PopoverTrigger>
            <PopoverContent tone="panel" align="end" className="w-80">
              <div className="space-y-3 p-3 text-xs">
                {model.scope.host === 'local' ? (
                  <div className="border-b border-border pb-3">
                    <WorldProcessingSettingsControl
                      workspace={model.scope.workspace}
                      compact
                      onPreferenceChange={setProcessingModel}
                    />
                  </div>
                ) : null}
                <div className="space-y-1.5">
                  <p className="text-2xs font-medium text-muted-foreground">
                    {t('investment.viewOptions', 'View options')}
                  </p>
                  <label className="flex cursor-pointer items-center gap-2 py-0.5">
                    <Checkbox
                      checked={prefs.showDates}
                      onCheckedChange={(checked) => setPrefs({ showDates: checked === true })}
                    />
                    <span>{t('investment.knowledgeHub.showDates', 'Show event dates')}</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 py-0.5">
                    <Checkbox
                      checked={prefs.showRevisions}
                      onCheckedChange={(checked) => setPrefs({ showRevisions: checked === true })}
                    />
                    <span>{t('investment.knowledgeHub.showRevisions', 'Show revisions')}</span>
                  </label>
                </div>
                <div className="space-y-1 border-t border-border pt-2">
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="w-full justify-start"
                    onClick={() => model.open('setup', labels.setup)}
                  >
                    {t('investment.knowledgeHub.configureCriteria', 'Edit definitions')}
                  </Button>
                </div>
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </header>

      {tab === 'sources' ? (
        <KnowledgeSourcesPanel
          key={JSON.stringify(model.scope)}
          model={model}
          openConnectMenuOnMount={openConnectOnSources}
        />
      ) : (
        <div className="space-y-4">
          {field?.enabled && field.text ? (
            <div className="space-y-2 rounded-lg border border-border bg-card p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-foreground">
                  {activeView === 'custom'
                    ? current?.customName || labels.custom
                    : labels[activeView]}
                </span>
                {prefs.showRevisions ? <Badge variant="outline">v{revisionNumber}</Badge> : null}
              </div>
              <p className="whitespace-pre-wrap text-foreground">{field.text}</p>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => actions.update({ pinned: { citation } })}
                >
                  <Pin className="size-3.5" />
                  {t('investment.pin', 'Pin revision')}
                </Button>
                <Cite model={model} citation={citation} />
              </div>
            </div>
          ) : null}

          {tab === 'world' ? (
            <WorldExplorer
              model={model}
              viewMode={prefs.worldViewMode}
              onChangeViewMode={(next) => setPrefs({ worldViewMode: next })}
              showDates={prefs.showDates}
              showRevisions={prefs.showRevisions}
              controlledState={worldState}
              onDispatch={dispatchWorld}
              onOpenSources={() => {
                setOpenConnectOnSources(false)
                setTab('sources')
              }}
              onConnectSource={() => {
                setOpenConnectOnSources(true)
                setTab('sources')
              }}
              onCompareInLens={(seed) => {
                setLensSeed(seed)
                setTab('lens')
              }}
            />
          ) : null}

          {tab === 'lens' && model.scope.host === 'local' ? (
            <LensWorkspace
              key={model.scope.workspace}
              workspace={model.scope.workspace}
              seed={lensSeed}
              onClose={() => setLensSeed(null)}
            />
          ) : null}

          {tab === 'lens' && !lensSeed && (!field?.enabled || !field.text) ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4 text-xs">
              <div className="space-y-0.5">
                <h2 className="text-sm font-medium text-foreground">{labels.lens}</h2>
                <p className="text-muted-foreground">
                  {t(
                    'investment.lens.emptyHint',
                    'Define analytical checkpoints and quantitative watch criteria for this workspace.'
                  )}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => model.open('setup', labels.setup)}
              >
                {t('investment.knowledgeHub.configureCriteria', 'Edit definitions')}
              </Button>
            </div>
          ) : null}

          {tab !== 'custom' && model.scope.host === 'local' ? (
            <Collapsible open={recordsOpen} onOpenChange={setRecordsOpen} asChild>
              <div className="rounded-lg border border-border bg-card/50">
                <CollapsibleTrigger asChild>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-muted-foreground hover:text-foreground"
                  >
                    <ChevronRight
                      className={
                        recordsOpen
                          ? 'size-3.5 rotate-90 transition-transform'
                          : 'size-3.5 transition-transform'
                      }
                    />
                    {t(
                      'investment.knowledgeHub.localRecordsToggle',
                      'Local records & graph storage'
                    )}
                  </button>
                </CollapsibleTrigger>
                <CollapsibleContent asChild>
                  <div className="space-y-4 border-t border-border p-3.5">
                    <WorkspaceResearch
                      key={JSON.stringify([tab, model.scope])}
                      workspace={model.scope.workspace}
                      view={tab}
                    />
                    {field?.enabled && model.sessions.length ? (
                      <WorldEditor key={tab} view={tab} model={model} paneTabId={paneTabId} />
                    ) : null}
                    <PublishedGraph
                      key={JSON.stringify([tab, paneTabId, history.length])}
                      model={model}
                      view={tab}
                      paneTabId={paneTabId}
                    />
                  </div>
                </CollapsibleContent>
              </div>
            </Collapsible>
          ) : null}
        </div>
      )}
    </section>
  )
}
