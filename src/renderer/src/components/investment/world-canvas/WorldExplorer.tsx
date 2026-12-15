import { useEffect, useMemo, useReducer } from 'react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import type { WorldPage } from '../../../../../shared/loupist/world-query'
import { Button } from '../../ui/button'
import type { InvestmentModel } from '../investment-context'
import { workspaceKey } from '../investment-state'
import { useWorldExplorerQueries } from './use-world-explorer-queries'
import { sanitizeWorldLabel } from './world-authority'
import { WorldCanvas } from './WorldCanvas'
import { WorldSetup } from '../WorldSetup'
import { WorldEmptyState } from './WorldEmptyState'
import {
  hasActiveWorldFilters,
  INITIAL_WORLD_EXPLORER_STATE,
  worldExplorerReducer,
  type WorldExplorerAction,
  type WorldExplorerState
} from './world-explorer-state'
import { buildWorldInspectorModel } from './world-inspector-model'
import { publishWorldInspectorSnapshot } from './world-inspector-sync'
import { WorldInspectorPanel, type LensComparisonSeed } from './WorldInspectorPanel'
import { WorldListView } from './WorldListView'
import { WorldToolbar } from './WorldToolbar'

const EMPTY_WORLD_PAGE: WorldPage = {
  generation: 0,
  entityCount: 0,
  cursor: null,
  truncated: false,
  collapsed: false,
  restrictedRefs: [],
  hits: [],
  nodes: [],
  edges: [],
  sharedNeighbors: [],
  sharedRelations: [],
  alignedMetrics: []
}

export function WorldExplorer({
  model,
  viewMode,
  onChangeViewMode,
  showDates,
  showRevisions,
  controlledState,
  onDispatch,
  onOpenSources,
  onConnectSource,
  onCompareInLens
}: {
  model: InvestmentModel
  viewMode: 'graph' | 'list'
  onChangeViewMode: (next: 'graph' | 'list') => void
  showDates: boolean
  showRevisions: boolean
  controlledState?: WorldExplorerState
  onDispatch?: (action: WorldExplorerAction) => void
  onOpenSources: () => void
  onConnectSource: () => void
  onCompareInLens: (seed: LensComparisonSeed) => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [internalState, internalDispatch] = useReducer(
    worldExplorerReducer,
    INITIAL_WORLD_EXPLORER_STATE
  )
  const state = controlledState ?? internalState
  const dispatch = onDispatch ?? internalDispatch
  const scopeKey = workspaceKey(model.scope)

  const queries = useWorldExplorerQueries({
    workspace: model.scope.workspace,
    host: model.scope.host,
    state,
    t
  })

  const displayLabels = useMemo(() => {
    const map = new Map<string, string>()
    if (!queries.displayPage) {
      return map
    }
    const combinedHits = [...queries.displayPage.hits, ...queries.detailHits]
    for (const node of queries.displayPage.nodes) {
      map.set(
        node.id,
        sanitizeWorldLabel(node.label, node.id, combinedHits, model.assets, locale, t)
      )
    }
    return map
  }, [locale, model.assets, queries.detailHits, queries.displayPage, t])

  const inspectorModel = useMemo(
    () =>
      buildWorldInspectorModel({
        selection: state.selection,
        page: queries.displayPage,
        detailHits: queries.detailHits,
        displayLabels,
        watchedAssets: model.assets,
        locale,
        t
      }),
    [
      displayLabels,
      locale,
      model.assets,
      queries.detailHits,
      queries.displayPage,
      state.selection,
      t
    ]
  )

  useEffect(() => {
    publishWorldInspectorSnapshot(
      scopeKey,
      inspectorModel
        ? {
            title: inspectorModel.title,
            kind: inspectorModel.kind,
            highestRank: inspectorModel.highestRank,
            contestedCount: inspectorModel.contestedCount,
            evidenceCount: inspectorModel.evidenceCount,
            hasCustomConnector: inspectorModel.taint.hasCustomConnector
          }
        : null
    )
    return () => publishWorldInspectorSnapshot(scopeKey, null)
  }, [inspectorModel, scopeKey])

  const entityOptions = useMemo(() => {
    if (!queries.displayPage) {
      return []
    }
    return queries.displayPage.nodes
      .filter((node) => node.kind === 'entity')
      .map((node) => ({ id: node.id, label: displayLabels.get(node.id) ?? node.label }))
      .slice(0, 60)
  }, [displayLabels, queries.displayPage])

  if (queries.initialLoading) {
    return (
      <div
        data-world-skeleton="true"
        aria-busy="true"
        aria-label={t('investment.worldCanvas.loadingWorld', 'Loading World graph…')}
        className="space-y-3"
      >
        <div className="h-9 animate-pulse rounded-md border border-border bg-muted/50 motion-reduce:animate-none" />
        <div className="grid gap-3 @[54rem]:grid-cols-[minmax(0,1fr)_330px]">
          <div className="h-[440px] animate-pulse rounded-lg border border-border bg-muted/40 motion-reduce:animate-none" />
          <div className="h-[440px] animate-pulse rounded-lg border border-border bg-muted/40 motion-reduce:animate-none" />
        </div>
      </div>
    )
  }

  if (!queries.apiAvailable || queries.failure || queries.errorMessage) {
    return (
      <section className="flex min-h-[320px] flex-col items-center justify-center gap-3 rounded-lg border border-border bg-card p-6 text-center">
        <WorldSetup
          key={scopeKey}
          workspace={model.scope.workspace}
          state={model.scope.host !== 'local' ? 'remote' : (queries.failure ?? 'unavailable')}
          retry={queries.refresh}
        />
        <Button variant="outline" size="sm" onClick={onOpenSources}>
          {t('investment.worldCanvas.importCsvJson', 'Import CSV or JSON')}
        </Button>
      </section>
    )
  }
  const isTrulyEmpty =
    queries.rawPage !== null &&
    queries.rawPage.entityCount === 0 &&
    queries.rawPage.nodes.length === 0 &&
    !hasActiveWorldFilters(queries.effectiveState)

  if (isTrulyEmpty) {
    return (
      <WorldEmptyState
        model={model}
        viewMode={viewMode}
        showDates={showDates}
        showRevisions={showRevisions}
        onOpenSources={onOpenSources}
        onConnectSource={onConnectSource}
      />
    )
  }

  const resolvedPage = queries.displayPage ?? EMPTY_WORLD_PAGE
  // Keep the keyboard target mounted during drill-down, with no prior cut visible.
  const pending = !queries.rawPage && !queries.errorMessage

  return (
    <section
      data-world-explorer="true"
      className="space-y-3"
      onKeyDown={(event) => {
        if (isImeOwnedKeyboardEvent(event)) {
          return
        }
        if (event.key === 'Escape' && state.community) {
          event.preventDefault()
          dispatch({ type: 'exitCommunity' })
        }
      }}
    >
      <WorldToolbar
        state={state}
        entityOptions={entityOptions}
        viewMode={viewMode}
        onChangeViewMode={onChangeViewMode}
        dispatch={dispatch}
        totalEntities={resolvedPage.entityCount}
        collapsed={resolvedPage.collapsed}
        showPendingIndicator={queries.showPendingIndicator}
        errorMessage={queries.errorMessage}
        onRetry={queries.refresh}
      />

      <div className="grid min-w-0 gap-3 @[54rem]:grid-cols-[minmax(0,1fr)_330px]">
        <div className="min-w-0">
          {resolvedPage.nodes.length === 0 && !pending ? (
            <div className="flex h-[320px] flex-col items-center justify-center gap-2 rounded-lg border border-border bg-card p-4 text-center text-xs">
              <p className="font-medium text-foreground">
                {t('investment.worldCanvas.noFilterMatches', 'No matching entities or connections')}
              </p>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => dispatch({ type: 'resetFilters' })}
              >
                {t('investment.worldCanvas.resetFilters', 'Reset filters')}
              </Button>
            </div>
          ) : viewMode === 'graph' ? (
            <WorldCanvas
              page={resolvedPage}
              mode={queries.queryRequest.mode}
              displayLabels={displayLabels}
              selection={state.selection}
              hasCommunity={Boolean(state.community)}
              onSelect={(next) => dispatch({ type: 'selectItem', selection: next })}
              onDrillDownCommunity={(node) =>
                dispatch({
                  type: 'drillDownCommunity',
                  communityId: node.communityId,
                  label: displayLabels.get(node.id) ?? node.label
                })
              }
              onFocusEntity={(node) =>
                dispatch({
                  type: 'focusEntity',
                  id: node.id,
                  label: displayLabels.get(node.id) ?? node.label
                })
              }
              onExitCommunity={() => dispatch({ type: 'exitCommunity' })}
              onLoadMore={queries.handleLoadMore}
              loadingMore={queries.loadingMore}
            />
          ) : (
            <WorldListView
              page={resolvedPage}
              displayLabels={displayLabels}
              selection={state.selection}
              onSelect={(next) => dispatch({ type: 'selectItem', selection: next })}
              onDrillDownCommunity={(node) =>
                dispatch({
                  type: 'drillDownCommunity',
                  communityId: node.communityId,
                  label: displayLabels.get(node.id) ?? node.label
                })
              }
            />
          )}
        </div>

        <WorldInspectorPanel
          model={model}
          page={resolvedPage}
          viewModel={inspectorModel}
          detailLoading={queries.detailLoading}
          onClearSelection={() => dispatch({ type: 'selectItem', selection: null })}
          onDrillDownCommunity={(communityId, label) =>
            dispatch({ type: 'drillDownCommunity', communityId, label })
          }
          onSelectContested={() => {
            const target = resolvedPage.nodes.find((node) => node.contestedCount > 0)
            if (target) {
              dispatch({ type: 'selectItem', selection: { kind: 'node', id: target.id } })
            }
          }}
          onCompareInLens={onCompareInLens}
        />
      </div>
    </section>
  )
}
