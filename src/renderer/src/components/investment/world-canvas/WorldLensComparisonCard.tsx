import { useEffect, useState } from 'react'
import { ArrowRightLeft, X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import type { WorldPage } from '../../../../../shared/loupist/world-query'
import { Badge } from '../../ui/badge'
import { Button } from '../../ui/button'
import type { InvestmentModel } from '../investment-context'
import {
  authorityBadgeVariant,
  formatAuthorityLabel,
  formatObservationAmount,
  formatObservationPeriod
} from './world-authority'
import type { LensComparisonSeed } from './WorldInspectorPanel'

export function WorldLensComparisonCard({
  model,
  seed,
  onClose
}: {
  model: InvestmentModel
  seed: LensComparisonSeed
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [peerId, setPeerId] = useState<string>(() => seed.peers[0]?.id ?? '')
  const [result, setResult] = useState<{
    key: string
    page: WorldPage | null
    failed: boolean
  } | null>(null)

  const api = model.scope.host === 'local' ? window.api?.loupist : undefined
  const selector = `id:${model.scope.workspace}`
  const requestKey = `${seed.subjectId}:${peerId}`

  useEffect(() => {
    if (!api || !peerId) {
      return
    }
    let active = true
    void api
      .worldQuery({
        mode: 'compare',
        from: seed.subjectId,
        to: peerId,
        limit: 120,
        selector,
        requestId: createNonSecureContextUuid()
      })
      .then((res) => {
        if (!active) {
          return
        }
        setResult({ key: requestKey, page: res, failed: false })
      })
      .catch(() => {
        if (!active) {
          return
        }
        setResult({ key: requestKey, page: null, failed: true })
      })
    return () => {
      active = false
    }
  }, [api, peerId, requestKey, seed.subjectId, selector])

  const current = result?.key === requestKey ? result : null
  const loading = Boolean(api && peerId) && current === null
  const failed = current?.failed ?? false
  const comparison = current?.page ?? null

  const selectedPeer = seed.peers.find((peer) => peer.id === peerId)
  const hitByRevision = new Map(comparison?.hits.map((hit) => [hit.revisionId, hit]) ?? [])

  return (
    <section
      data-world-lens-compare="true"
      className="space-y-3 rounded-lg border border-border bg-card p-4 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
        <div className="flex items-center gap-2">
          <ArrowRightLeft className="size-4 text-muted-foreground" />
          <h3 className="text-sm font-medium text-foreground">
            {t('investment.worldCanvas.lensCompareTitle', 'Peer comparison from World')} ·{' '}
            {seed.subjectLabel}
          </h3>
        </div>
        <Button type="button" size="xs" variant="ghost" onClick={onClose}>
          <X className="size-3.5" />
          {t('investment.close', 'Close')}
        </Button>
      </div>

      {seed.peers.length === 0 ? (
        <p className="text-muted-foreground">
          {t(
            'investment.worldCanvas.noPeersAvailable',
            'Select a cluster or search for related companies in World to compare peers.'
          )}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-muted-foreground">
            {t('investment.worldCanvas.compareAgainst', 'Compare against:')}
          </span>
          {seed.peers.map((peer) => (
            <Button
              key={peer.id}
              type="button"
              size="xs"
              variant={peer.id === peerId ? 'secondary' : 'outline'}
              onClick={() => setPeerId(peer.id)}
            >
              {peer.label}
            </Button>
          ))}
        </div>
      )}

      {loading ? (
        <p className="text-muted-foreground">
          {t('investment.worldCanvas.loadingComparison', 'Comparing aligned metrics…')}
        </p>
      ) : null}

      {failed ? (
        <p role="alert" className="text-destructive">
          {t('investment.worldCanvas.comparisonFailed', 'Could not compare these entities.')}
        </p>
      ) : null}

      {comparison && selectedPeer ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">
              {t('investment.worldCanvas.alignedMetricsCount', '{{count}} aligned metrics', {
                count: comparison.alignedMetrics.length
              })}
            </Badge>
            <Badge variant="outline">
              {t('investment.worldCanvas.sharedNeighborsCount', '{{count}} shared neighbors', {
                count: comparison.sharedNeighbors.length
              })}
            </Badge>
            {comparison.sharedRelations.map((relation) => (
              <Badge key={relation} variant="compactMuted">
                {relation}
              </Badge>
            ))}
          </div>

          {comparison.alignedMetrics.length > 0 ? (
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-2xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">
                      {t('investment.worldCanvas.metricCol', 'Metric')}
                    </th>
                    <th className="px-3 py-2 font-medium">{seed.subjectLabel}</th>
                    <th className="px-3 py-2 font-medium">{selectedPeer.label}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {comparison.alignedMetrics.map((pair) => {
                    const leftHit = hitByRevision.get(pair.left)
                    const rightHit = hitByRevision.get(pair.right)
                    const metric = leftHit?.observation?.measurement.metric ?? ''
                    const period = leftHit?.observation
                      ? formatObservationPeriod(
                          leftHit.observation.measurement.startUs,
                          leftHit.observation.measurement.endUs
                        )
                      : ''
                    return (
                      <tr key={`${pair.left}:${pair.right}`}>
                        <td className="px-3 py-2">
                          <span className="font-medium text-foreground">{metric}</span>
                          {period ? (
                            <span className="block font-mono text-2xs text-muted-foreground">
                              {period}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-3 py-2 tabular-nums">
                          {leftHit?.observation
                            ? formatObservationAmount(leftHit.observation)
                            : '—'}
                          {leftHit ? (
                            <div className="mt-1">
                              <Badge variant={authorityBadgeVariant(leftHit.authorityRank)}>
                                {formatAuthorityLabel(leftHit.authorityRank, t)}
                              </Badge>
                            </div>
                          ) : null}
                        </td>
                        <td className="px-3 py-2 tabular-nums">
                          {rightHit?.observation
                            ? formatObservationAmount(rightHit.observation)
                            : '—'}
                          {rightHit ? (
                            <div className="mt-1">
                              <Badge variant={authorityBadgeVariant(rightHit.authorityRank)}>
                                {formatAuthorityLabel(rightHit.authorityRank, t)}
                              </Badge>
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-muted-foreground">
              {t(
                'investment.worldCanvas.noAlignedMetricsYet',
                'No matching metric periods found between these two entities yet.'
              )}
            </p>
          )}
        </div>
      ) : null}
    </section>
  )
}
