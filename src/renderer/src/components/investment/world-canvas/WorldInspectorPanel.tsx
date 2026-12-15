import { useState } from 'react'
import {
  AlertTriangle,
  ArrowRightLeft,
  ChevronRight,
  LineChart,
  MessagesSquare,
  ShieldAlert,
  X
} from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { WorldHit, WorldPage } from '../../../../../shared/loupist/world-query'
import { Badge } from '../../ui/badge'
import { Button } from '../../ui/button'
import type { InvestmentModel } from '../investment-context'
import { useWorldFactActions, type LastDeletedWorldFact } from './use-world-fact-actions'
import { authorityBadgeVariant, formatAuthorityLabel } from './world-authority'
import type { WorldInspectorModel, WorldPeerCandidate } from './world-inspector-model'
import { WorldAskAgentBox } from './WorldAskAgentBox'
import {
  WorldInspectorIdle,
  WorldInspectorUndoBanner,
  type WorldEvidenceDisplay,
  WorldInspectorWitness
} from './WorldInspectorWitness'

export type LensComparisonSeed = {
  subjectId: string
  subjectLabel: string
  peers: WorldPeerCandidate[]
}

export function WorldInspectorPanel({
  model,
  page,
  viewModel,
  display,
  detailLoading,
  loadMoreDetails,
  onClearSelection,
  onDrillDownCommunity,
  onSelectContested,
  onCompareInLens,
  onRefresh
}: {
  model: InvestmentModel
  page: WorldPage
  viewModel: WorldInspectorModel | null
  display: WorldEvidenceDisplay
  detailLoading: boolean
  loadMoreDetails?: () => void
  onClearSelection: () => void
  onDrillDownCommunity: (communityId: string, label: string) => void
  onSelectContested: () => void
  onCompareInLens: (seed: LensComparisonSeed) => void
  onRefresh?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const factActions = useWorldFactActions({
    workspace: model.scope.workspace,
    host: model.scope.host,
    onRefresh: () => onRefresh?.(),
    t
  })

  if (!viewModel) {
    return (
      <WorldInspectorIdle
        page={page}
        lastDeleted={factActions.lastDeleted}
        restoring={factActions.restoring}
        onUndo={() => void factActions.undoLastDelete()}
        onDismissUndo={factActions.dismissUndo}
        onSelectContested={onSelectContested}
      />
    )
  }

  return (
    <InspectorDetail
      key={viewModel.id}
      model={model}
      viewModel={viewModel}
      display={display}
      detailLoading={detailLoading}
      loadMoreDetails={loadMoreDetails}
      lastDeleted={factActions.lastDeleted}
      deletingId={factActions.deletingId}
      restoring={factActions.restoring}
      onDeleteFact={
        model.scope.host === 'local' ? (hit) => void factActions.deleteFact(hit) : undefined
      }
      onUndoDelete={() => void factActions.undoLastDelete()}
      onDismissUndo={factActions.dismissUndo}
      onClearSelection={onClearSelection}
      onDrillDownCommunity={onDrillDownCommunity}
      onCompareInLens={onCompareInLens}
    />
  )
}

function InspectorDetail({
  model,
  viewModel,
  display,
  detailLoading,
  loadMoreDetails,
  lastDeleted,
  deletingId,
  restoring,
  onDeleteFact,
  onUndoDelete,
  onDismissUndo,
  onClearSelection,
  onDrillDownCommunity,
  onCompareInLens
}: {
  model: InvestmentModel
  viewModel: WorldInspectorModel
  display: WorldEvidenceDisplay
  detailLoading: boolean
  loadMoreDetails?: () => void
  lastDeleted: LastDeletedWorldFact | null
  deletingId: string | null
  restoring: boolean
  onDeleteFact?: (hit: WorldHit) => void
  onUndoDelete: () => void
  onDismissUndo: () => void
  onClearSelection: () => void
  onDrillDownCommunity: (communityId: string, label: string) => void
  onCompareInLens: (seed: LensComparisonSeed) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [askOpen, setAskOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const visibleEvidence = expanded ? viewModel.evidenceHits : viewModel.evidenceHits.slice(0, 20)
  const remaining = viewModel.evidenceHits.length - visibleEvidence.length

  const communityId = viewModel.communityId
  const chartSymbol = viewModel.chartSymbol

  const kindLabel =
    viewModel.kind === 'supernode'
      ? t('investment.worldCanvas.kindCluster', 'Cluster')
      : viewModel.kind === 'meta'
        ? t('investment.worldCanvas.kindClusterLink', 'Cluster link')
        : viewModel.kind === 'relation'
          ? t('investment.worldCanvas.kindRelation', 'Connection')
          : t('investment.worldCanvas.kindEntity', 'Entity')

  return (
    <aside
      data-world-inspector={viewModel.id}
      aria-label={t('investment.worldCanvas.inspectorTitle', 'Citation & authority inspector')}
      className="scrollbar-sleek flex max-h-[520px] flex-col gap-3 overflow-y-auto rounded-lg border border-border bg-card p-3.5 text-xs"
    >
      <WorldInspectorUndoBanner
        item={lastDeleted}
        restoring={restoring}
        onUndo={onUndoDelete}
        onDismiss={onDismissUndo}
      />
      <div className="space-y-1.5 border-b border-border pb-3">
        <div className="flex items-center justify-between gap-2">
          <Badge variant="outline">{kindLabel}</Badge>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={t('investment.close', 'Close')}
            onClick={onClearSelection}
          >
            <X className="size-3.5" />
          </Button>
        </div>
        <h3 className="text-sm font-semibold text-foreground break-words">{viewModel.title}</h3>
        {viewModel.subtitle ? <p className="text-muted-foreground">{viewModel.subtitle}</p> : null}

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {viewModel.authorityRanks.map((rank) => (
            <Badge
              key={rank}
              variant={authorityBadgeVariant(rank)}
              title={
                rank === viewModel.highestRank
                  ? t('investment.worldCanvas.authorityHeading', 'Highest source authority')
                  : undefined
              }
            >
              {formatAuthorityLabel(rank, t)}
            </Badge>
          ))}
          {viewModel.contestedCount > 0 ? (
            <Badge variant="warning">
              <AlertTriangle className="size-3" />
              {t('investment.worldCanvas.contestedCount', 'Contested {{count}}', {
                count: viewModel.contestedCount
              })}
            </Badge>
          ) : null}
          {viewModel.taint.hasCustomConnector ? (
            <Badge variant="compactOutline">
              <ShieldAlert className="size-3" />
              {t('investment.worldCanvas.customConnectorNotice', 'External connector')}
            </Badge>
          ) : null}
          {!viewModel.taint.hasCustomConnector && viewModel.taint.hasExternalText ? (
            <Badge variant="compactMuted">
              {t('investment.worldCanvas.externalTextNotice', 'External text')}
            </Badge>
          ) : null}
        </div>
      </div>

      {viewModel.kind === 'supernode' && communityId ? (
        <Button
          type="button"
          size="sm"
          variant="default"
          className="w-full justify-between"
          onClick={() => onDrillDownCommunity(communityId, viewModel.title)}
        >
          <span>{t('investment.worldCanvas.exploreClusterAction', 'Explore cluster members')}</span>
          <ChevronRight className="size-4" />
        </Button>
      ) : null}

      <div className="flex flex-wrap gap-1.5">
        <Button
          type="button"
          size="xs"
          variant={askOpen ? 'secondary' : 'outline'}
          onClick={() => setAskOpen((prev) => !prev)}
        >
          <MessagesSquare className="size-3.5" />
          {t('investment.worldCanvas.askAgent', 'Ask Agent')}
        </Button>
        {chartSymbol ? (
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() =>
              model.openObject(
                { kind: 'chart', objectId: chartSymbol, label: chartSymbol },
                'open-beside',
                { kind: 'user' }
              )
            }
          >
            <LineChart className="size-3.5" />
            {t('investment.tree.openChart', 'Open Chart')}
          </Button>
        ) : null}
        {viewModel.kind === 'entity' ? (
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() =>
              onCompareInLens({
                subjectId: viewModel.id,
                subjectLabel: viewModel.title,
                peers: viewModel.peers
              })
            }
          >
            <ArrowRightLeft className="size-3.5" />
            {t('investment.worldCanvas.compareInLens', 'Compare in Lens')}
          </Button>
        ) : null}
      </div>

      {askOpen ? (
        <WorldAskAgentBox
          model={model}
          draftText={viewModel.askAgentDraft}
          onClose={() => setAskOpen(false)}
        />
      ) : null}

      {viewModel.kind === 'supernode' && viewModel.topLabels?.length ? (
        <div className="space-y-1.5">
          <p className="text-2xs font-medium text-muted-foreground">
            {t('investment.worldCanvas.topMembersHeading', 'Key entities in cluster')}
          </p>
          <div className="flex flex-wrap gap-1">
            {viewModel.topLabels.map((label) => (
              <Badge key={label} variant="compactOutline">
                {label}
              </Badge>
            ))}
          </div>
        </div>
      ) : null}

      {viewModel.contestedGroups.length > 0 || viewModel.contestedStatements.length > 0 ? (
        <section
          data-world-contested-section="true"
          aria-label={t(
            'investment.worldCanvas.contestedHeading',
            'Conflicting witness comparison'
          )}
          className="space-y-2 border-t border-border pt-2.5"
        >
          <div className="flex items-center gap-1.5">
            <AlertTriangle className="size-3.5 text-status-warning-text" />
            <h4 className="font-semibold text-status-warning-text">
              {t('investment.worldCanvas.contestedHeading', 'Conflicting witness comparison')}
            </h4>
          </div>
          {viewModel.contestedGroups.map((group) => (
            <div key={group.key} className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1 text-2xs">
                <span className="font-medium text-foreground">{group.metricLabel}</span>
                <span className="font-mono text-muted-foreground">
                  {group.periodLabel} · {group.basisLabel}
                </span>
              </div>
              <div className="space-y-1.5">
                {group.witnesses.map((witness) => (
                  <WorldInspectorWitness
                    display={display}
                    key={witness.revisionId}
                    hit={witness}
                    contested
                    onDelete={onDeleteFact}
                    deleting={deletingId === witness.revisionId}
                  />
                ))}
              </div>
            </div>
          ))}
          {viewModel.contestedStatements.map((hit) => (
            <WorldInspectorWitness
              display={display}
              key={hit.revisionId}
              hit={hit}
              contested
              onDelete={onDeleteFact}
              deleting={deletingId === hit.revisionId}
            />
          ))}
        </section>
      ) : null}

      <section
        aria-label={t('investment.worldCanvas.citationsHeading', 'Verified citations & sources')}
        className="space-y-2 border-t border-border pt-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-medium text-foreground">
            {t('investment.worldCanvas.citationsHeading', 'Verified citations & sources')}
          </h4>
          {detailLoading ? (
            <span className="text-2xs text-muted-foreground">
              {t('investment.worldCanvas.loadingDetails', 'Loading citations…')}
            </span>
          ) : null}
        </div>
        {viewModel.evidenceHits.length === 0 && !detailLoading ? (
          <p className="text-muted-foreground">
            {viewModel.contestedGroups.length > 0 || viewModel.contestedStatements.length > 0
              ? t(
                  'investment.worldCanvas.onlyContestedFacts',
                  'All matching facts for this selection are shown in the conflict comparison above.'
                )
              : t(
                  'investment.worldCanvas.noCitationsLoaded',
                  'No public citations loaded for this item.'
                )}
          </p>
        ) : (
          <div className="space-y-1.5">
            {visibleEvidence.map((hit) => (
              <WorldInspectorWitness
                display={display}
                key={hit.revisionId}
                hit={hit}
                onDelete={onDeleteFact}
                deleting={deletingId === hit.revisionId}
              />
            ))}
          </div>
        )}
        {remaining > 0 ? (
          <Button type="button" size="xs" variant="outline" onClick={() => setExpanded(true)}>
            {t('investment.worldCanvas.showRemaining', 'Show remaining ({{count}})', {
              count: remaining
            })}
          </Button>
        ) : (
          loadMoreDetails && (
            <Button type="button" size="xs" variant="outline" onClick={loadMoreDetails}>
              {t('investment.worldCanvas.loadMore', 'Load next page')}
            </Button>
          )
        )}
      </section>
    </aside>
  )
}
