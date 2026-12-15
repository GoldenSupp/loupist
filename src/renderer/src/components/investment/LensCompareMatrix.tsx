// @protected-copy scope=file
import { useEffect, useState } from 'react'
import { ArrowRightLeft, X } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { parseComparison } from '../../../../shared/lens-perspective'
import {
  compareFigures,
  readFigures,
  type Figure,
  type LensRequest
} from '../../../../shared/loupist/lens'
import metrics from '../../../../../crates/loupist-knowledge/data/financial_metrics.v1.json'
import { languages } from '../../../../../crates/loupist-knowledge/data/number_scales_units.v1.json'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import type { LensComparisonSeed } from './world-canvas/WorldInspectorPanel'
import {
  WorldInspectorWitness,
  type WorldEvidenceDisplay
} from './world-canvas/WorldInspectorWitness'
import { formatObservationAmount, formatObservationPeriod } from './world-canvas/world-authority'

type Props = {
  workspace: string
  display: WorldEvidenceDisplay
  seed: LensComparisonSeed | null
  onClose: () => void
  onOpenWorld?: () => void
  submit?: (request: LensRequest) => void
  busy: boolean
}
type Peer = { id: string; label: string }

const metricNames = new Map(Object.entries(metrics))

function metricName(metric: string, locale: string) {
  const code = metric.split(':').at(-1)!
  const language = locale.startsWith('zh')
    ? /Hant|TW|HK/.test(locale)
      ? 'zh-Hant'
      : 'zh-Hans'
    : locale.split('-')[0]
  return metricNames.get(code)?.[Math.max(0, languages.indexOf(language))] ?? metric
}

export function LensCompareMatrix({
  workspace,
  display,
  seed,
  onClose,
  onOpenWorld,
  submit,
  busy
}: Props) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const api = window.api?.loupist
  const selector = `id:${workspace}`
  const [catalog, setCatalog] = useState<Peer[]>([])
  const [picked, setPicked] = useState<string[] | null>(null)
  const [selected, setSelected] = useState('')
  const [counter, setCounter] = useState('')
  const [version, reload] = useState(0)
  const [result, setResult] = useState<{
    key: string
    rows?: ReturnType<typeof compareFigures>
    failed?: boolean
  }>()
  const peers = seed ? [{ id: seed.subjectId, label: seed.subjectLabel }, ...seed.peers] : catalog
  const ids = picked ?? peers.slice(0, 2).map((p) => p.id)
  const queryKey = JSON.stringify([version, ids])
  const rows = result?.key === queryKey ? result.rows : undefined
  const witnesses = rows
    ?.flatMap((row) => row.cells)
    .find((cell) => cell.some((h) => h.revisionId === selected))
  const focus = witnesses?.[0]
  useEffect(() => {
    if (!api) {
      return
    }
    return api.subscribe((n) => {
      if (n.workspace === workspace && n.domain === 'knowledge' && !n.chatKnowledge) {
        if (n.revoked) {
          setCatalog([])
          setSelected('')
          setPicked(null)
        }
        reload((v) => v + 1)
      }
    })
  }, [api, workspace])
  useEffect(() => {
    if (!api || seed) {
      return
    }
    let live = true
    void api
      .worldQuery({
        selector,
        mode: 'neighborhood',
        limit: 150,
        requestId: createNonSecureContextUuid()
      })
      .then((page) => {
        if (!live) {
          return
        }
        const candidates = new Map(
          page.nodes.filter((n) => n.kind === 'entity').map((n) => [n.id, n.label])
        )
        for (const h of page.hits) {
          if (h.observation) {
            candidates.set(h.fromId, h.from)
          }
        }
        setCatalog(Array.from(candidates, ([id, label]) => ({ id, label })).slice(0, 16))
      })
      .catch(() => {
        if (live) {
          setCatalog([])
        }
      })
    return () => {
      live = false
    }
  }, [api, seed, selector, version])
  const peerKey = JSON.stringify(ids)
  useEffect(() => {
    if (!api) {
      return
    }
    const entities: string[] = JSON.parse(peerKey)
    if (entities.length < 2) {
      return
    }
    let live = true
    void readFigures((request) => {
      if (!live) {
        throw new Error('stale')
      }
      return api.worldQuery({ ...request, selector, requestId: createNonSecureContextUuid() })
    }, entities)
      .then(({ hits }) => {
        if (live) {
          setResult({ key: queryKey, rows: compareFigures(entities, hits) })
        }
      })
      .catch(() => {
        if (live) {
          setResult({ key: queryKey, failed: true })
        }
      })
    return () => {
      live = false
    }
  }, [api, selector, queryKey, peerKey])
  function cellButton(cell: Figure[]) {
    if (!cell.length) {
      return '—'
    }
    const hit = cell[0]
    return (
      <Button
        type="button"
        size="inlineText"
        variant="ghost-inset"
        className="max-w-64 text-left whitespace-normal"
        aria-pressed={cell.some((h) => h.revisionId === selected)}
        onClick={() => {
          setSelected(hit.revisionId)
          setCounter('')
        }}
      >
        <span className="flex min-w-0 flex-col items-start gap-1 px-1 py-1.5">
          <span className="tabular-nums wrap-anywhere">
            {formatObservationAmount(hit.observation)}
          </span>
          <span className="text-2xs font-normal break-words text-muted-foreground">
            {hit.citation.cell?.label ?? hit.relation}
          </span>
          {cell.some((h) => h.contested) && (
            <Badge variant="warning">{t('investment.lens.contested', 'Contested')}</Badge>
          )}
        </span>
      </Button>
    )
  }
  return (
    <section
      data-world-lens-compare="true"
      className="min-w-0 space-y-3 rounded-lg border border-border bg-card p-3.5 text-xs text-card-foreground"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-medium">
          <ArrowRightLeft className="size-4 text-muted-foreground" />
          {t('investment.lens.matrix', 'Compare peers')}{' '}
          <span className="text-xs text-muted-foreground">{ids.length}/8</span>
        </h3>
        {seed && (
          <Button size="xs" variant="ghost" onClick={onClose}>
            <X className="size-3.5" />
            {t('investment.close', 'Close')}
          </Button>
        )}
      </header>
      {peers.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-dashed border-border bg-background/60 p-3">
          <p className="min-w-0 flex-1 text-muted-foreground">
            {t(
              'investment.lens.emptyWorldGuidance',
              'Research companies with an agent in chat to compare them here.'
            )}
          </p>
          {onOpenWorld ? (
            <Button type="button" size="xs" variant="outline" onClick={onOpenWorld}>
              {t('investment.lens.openWorld', 'Open World')}
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {peers.map((p) => {
            const active = ids.includes(p.id)
            return (
              <Button
                key={p.id}
                size="xs"
                variant={active ? 'secondary' : 'outline'}
                aria-pressed={active}
                disabled={active ? p.id === seed?.subjectId || ids.length === 1 : ids.length === 8}
                onClick={() => {
                  setPicked((previous) => {
                    const next = previous ?? ids
                    return next.includes(p.id)
                      ? next.filter((id) => id !== p.id)
                      : [...next, p.id].slice(0, 8)
                  })
                  setSelected('')
                }}
              >
                {p.label}
              </Button>
            )
          })}
        </div>
      )}
      {peers.length > 0 && ids.length < 2 ? (
        <p className="text-muted-foreground">
          {t('investment.lens.choose', 'Select 2–8 peers or open a comparison from World.')}
        </p>
      ) : null}
      {ids.length >= 2 && (
        <>
          {result?.key === queryKey && result.failed ? (
            <p role="alert">
              {t('investment.worldCanvas.comparisonFailed', 'Could not compare these entities.')}
            </p>
          ) : !rows ? (
            <p className="text-muted-foreground">
              {t('investment.worldCanvas.loadingComparison', 'Comparing aligned metrics…')}
            </p>
          ) : !rows.length ? (
            <p className="text-muted-foreground">
              {t(
                'investment.lens.noMatch',
                'No compatible figures for these peers. Check the period, scope, basis, class, unit and currency.'
              )}
            </p>
          ) : (
            <div className="scrollbar-sleek max-h-80 overflow-auto rounded-md border border-border">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-muted text-muted-foreground">
                  <tr>
                    <th className="sticky left-0 z-10 min-w-48 bg-muted px-3 py-2 font-medium">
                      {t('investment.worldCanvas.metricCol', 'Metric')}
                    </th>
                    {ids.map((id) => (
                      <th key={id} className="min-w-40 px-3 py-2 font-medium">
                        {peers.find((p) => p.id === id)?.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                {[false, true].map((adjusted) => {
                  const group = rows.filter((row) => row.adjusted === adjusted)
                  if (!group.length) {
                    return null
                  }
                  return (
                    <tbody key={String(adjusted)} className="divide-y divide-border">
                      <tr>
                        <th
                          colSpan={ids.length + 1}
                          className="bg-muted/50 px-3 py-1.5 text-2xs font-medium"
                        >
                          <span className="sticky left-3">
                            {adjusted
                              ? t('investment.lens.adjusted', 'Non-GAAP / Adjusted')
                              : t('investment.lens.reported', 'Reported figures')}
                          </span>
                        </th>
                      </tr>
                      {group.map(({ key, first, cells }) => {
                        const m = first.observation.measurement
                        return (
                          <tr key={key}>
                            <th
                              scope="row"
                              className="sticky left-0 max-w-64 space-y-0.5 bg-card px-3 py-2 font-medium break-words"
                            >
                              {metricName(m.metric, locale)}
                              <div className="text-2xs font-normal text-muted-foreground">
                                {formatObservationPeriod(m.startUs, m.endUs)}
                              </div>
                              <div className="text-2xs font-normal text-muted-foreground">
                                {[
                                  m.measurementScope,
                                  m.basis,
                                  first.citation.cell?.shareClass,
                                  m.unit
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            </th>
                            {cells.map((cell, index) => (
                              <td key={ids[index]} className="px-2 py-1">
                                {cellButton(cell)}
                              </td>
                            ))}
                          </tr>
                        )
                      })}
                    </tbody>
                  )
                })}
              </table>
            </div>
          )}
        </>
      )}
      {focus && witnesses && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-medium">
              {focus.from} · {focus.citation.cell?.label ?? focus.relation}
            </h4>
            <Button size="xs" variant="ghost" onClick={() => setSelected('')}>
              {t('investment.close', 'Close')}
            </Button>
          </div>
          <div className="grid gap-2 @xl:grid-cols-2">
            {witnesses.map((hit) => (
              <div className="min-w-0 space-y-1" key={hit.revisionId}>
                <WorldInspectorWitness display={display} hit={hit} contested={hit.contested} />
                <p className="select-text font-mono text-2xs break-all text-muted-foreground">
                  {hit.citation.cell?.label}
                  {display.showRevisions && ` · ${hit.revisionId}`}
                </p>
              </div>
            ))}
          </div>
          {submit && (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                if (parseComparison(counter)) {
                  submit({
                    action: 'follow',
                    entity: focus.fromId,
                    revision: focus.revisionId,
                    counter
                  })
                }
              }}
            >
              <label className="min-w-44 flex-1 space-y-1">
                <span>
                  {t(
                    'investment.lens.threshold',
                    'Alert on a conflict or when this figure meets the condition'
                  )}
                </span>
                <Input
                  density="compact"
                  placeholder="<100"
                  value={counter}
                  onChange={(e) => setCounter(e.target.value)}
                />
              </label>
              <Button size="sm" disabled={busy || !parseComparison(counter)} type="submit">
                {t('investment.lens.follow', 'Follow figure')}
              </Button>
            </form>
          )}
        </div>
      )}
    </section>
  )
}
