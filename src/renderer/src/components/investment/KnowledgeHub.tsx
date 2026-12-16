import { toast } from 'sonner'
import { useEffect, useReducer, useState } from 'react'
import { Settings2 } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'

import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import type { InvestmentModel } from './investment-context'
import { viewLabels } from './investment-labels'
import { knowledgeViews, type KnowledgeView } from './investment-state'
import {
  DEFAULT_KNOWLEDGE_PREFS,
  KNOWLEDGE_PREFS_KEY,
  useInvestmentViewPrefs
} from './investment-view-prefs'
import { KnowledgeRequests } from './WorkspaceData'

import { ChatKnowledgeSettingsControl } from './ChatKnowledgeSettingsControl'
import { WorldProcessingSettingsControl } from './world-processor/WorldProcessingSettingsControl'
import { WorldExplorer } from './world-canvas/WorldExplorer'
import {
  INITIAL_WORLD_EXPLORER_STATE,
  worldExplorerReducer
} from './world-canvas/world-explorer-state'
import type { LensComparisonSeed } from './world-canvas/WorldInspectorPanel'
import { onLensReopen } from './workspace-object-opener'
import { LensWikiWorkspace } from './LensWikiWorkspace'
import { LensExchange } from './LensExchange'
import { useLensCall } from './lens-api'

export function KnowledgeHub({
  model,
  initialTab = 'world',
  initialEntityId,
  initialPageId,
  initialGraph = false
}: {
  model: InvestmentModel
  initialTab?: KnowledgeView
  initialPageId?: string
  initialEntityId?: string
  initialGraph?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const labels = viewLabels(t)
  const [tab, setTab] = useState<KnowledgeView>(initialTab)
  useEffect(() => {
    if (model.scope.host !== 'local') {
      return
    }
    return window.api?.loupist?.subscribe((notice) => {
      if (notice.workspace === model.scope.workspace && notice.lensAlert) {
        toast.warning(t('investment.wiki.alert', 'A Lens check needs attention.'), {
          id: `lens-${notice.workspace}`,
          action: { label: labels.lens, onClick: () => setTab('lens') }
        })
      }
    })
  }, [model.scope.host, model.scope.workspace, labels.lens, t])
  const [prefs, setPrefs] = useInvestmentViewPrefs(KNOWLEDGE_PREFS_KEY, DEFAULT_KNOWLEDGE_PREFS)
  const [lensSeed, setLensSeed] = useState<LensComparisonSeed | null>(null)
  const [reopened, reopen] = useReducer((n) => n + 1, 0)
  useEffect(
    () =>
      model.tabId
        ? onLensReopen(model.tabId, () => {
            setTab('lens')
            setLensSeed(null)
            reopen()
          })
        : undefined,
    [model.tabId]
  )
  const [forceGraph, setForceGraph] = useState(initialGraph)
  const [worldState, dispatchWorld] = useReducer(
    worldExplorerReducer,
    INITIAL_WORLD_EXPLORER_STATE,
    (state) =>
      initialEntityId
        ? worldExplorerReducer(state, {
            type: 'focusEntity',
            id: initialEntityId,
            label: initialEntityId
          })
        : state
  )

  const request = useLensCall(model.scope.workspace)
  return (
    <section className="min-w-0 space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-base font-semibold tracking-tight text-foreground">
            {t('investment.knowledgeHeading', 'Knowledge')}
          </h1>
          <div
            role="tablist"
            aria-label={t('investment.knowledgeHub.engineTabs', 'Knowledge views')}
            className="inline-flex rounded-md border border-border bg-muted/40 p-0.5"
          >
            {knowledgeViews.map((item) => {
              const selected = tab === item
              return (
                <button
                  key={item}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setTab(item)}
                  className={
                    selected
                      ? 'rounded-sm bg-background px-2.5 py-1 text-xs font-medium text-foreground shadow-xs'
                      : 'rounded-sm px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground'
                  }
                >
                  {labels[item]}
                </button>
              )
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {tab === 'world' && model.scope.host === 'local' && (
            <LensExchange
              workspace={model.scope.workspace}
              domain="world"
              request={request}
              refresh={() => dispatchWorld({ type: 'selectItem', selection: null })}
            />
          )}
          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" size="sm" variant="ghost">
                <Settings2 className="size-3.5" />
                {t('investment.knowledgeHub.settings', 'Knowledge settings')}
              </Button>
            </PopoverTrigger>
            <PopoverContent
              tone="panel"
              align="end"
              className="w-80"
              onInteractOutside={(event) => {
                const target = event.target
                if (target instanceof Element && target.closest('[data-slot="popover-content"]')) {
                  event.preventDefault()
                }
              }}
            >
              <div className="space-y-3 p-3 text-xs">
                {model.scope.host === 'local' ? (
                  <div className="space-y-3 border-b border-border pb-3">
                    <WorldProcessingSettingsControl workspace={model.scope.workspace} />
                    <ChatKnowledgeSettingsControl workspace={model.scope.workspace} />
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
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </header>

      {model.scope.host === 'local' ? (
        <KnowledgeRequests key={model.scope.workspace} workspace={model.scope.workspace} />
      ) : null}

      {tab === 'world' ? (
        <WorldExplorer
          model={model}
          viewMode={forceGraph ? 'graph' : prefs.worldViewMode}
          onChangeViewMode={(next) => {
            setForceGraph(false)
            setPrefs({ worldViewMode: next })
          }}
          showDates={prefs.showDates}
          showRevisions={prefs.showRevisions}
          controlledState={worldState}
          onDispatch={dispatchWorld}
          onCompareInLens={(seed) => {
            setLensSeed(seed)
            setTab('lens')
          }}
        />
      ) : null}

      {tab === 'lens' &&
        (model.scope.host === 'local' ? (
          <LensWikiWorkspace
            key={reopened}
            model={model}
            request={request}
            seed={lensSeed}
            initialPageId={initialPageId}
            clearSeed={() => setLensSeed(null)}
          />
        ) : (
          <p>{t('investment.wiki.local', 'Open this project on its local host to use Lens.')}</p>
        ))}
    </section>
  )
}
