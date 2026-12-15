// @protected-copy scope=file
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { LensDesk, LensFinding, LensRequest } from '../../../../shared/loupist/lens'
import type { WorldPage } from '../../../../shared/loupist/world-query'
import { Button } from '../ui/button'
import { Badge } from '../ui/badge'
import { Input } from '../ui/input'
import { Switch } from '../ui/switch'
import type { LensComparisonSeed } from './world-canvas/WorldInspectorPanel'
import type { WorldEvidenceDisplay } from './world-canvas/WorldInspectorWitness'
import type { WorldSelection } from './world-canvas/world-explorer-state'
import { WorldCanvas } from './world-canvas/WorldCanvas'
import { LensCompareMatrix } from './LensCompareMatrix'

function status(finding: LensFinding, t: Translate) {
  return {
    supported: t('investment.lens.supported', 'Supported'),
    contradicted: t('investment.lens.contradicted', 'Contradicted'),
    unmet: t('investment.lens.unmet', 'Unmet'),
    blocked: t('investment.lens.blocked', 'Blocked')
  }[finding.state]
}

function evidence(finding: LensFinding, t: Translate, showRevisions: boolean) {
  return (
    <article
      key={finding.id}
      className="min-w-0 space-y-1 rounded-md border border-border bg-background p-2.5 text-foreground"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={finding.state === 'contradicted' ? 'warning' : 'outline'}>
          {status(finding, t)}
        </Badge>
        <span className="font-medium break-all">{finding.label}</span>
        {finding.userEdited && (
          <Badge variant="secondary">{t('investment.lens.edited', 'User edited')}</Badge>
        )}
      </div>
      {finding.revisions.map((revision, i) => (
        <div key={revision} className="flex flex-wrap items-baseline gap-2 break-all">
          <span className="tabular-nums">{finding.values[i]}</span>
          {showRevisions && (
            <span className="select-text font-mono text-2xs text-muted-foreground">{revision}</span>
          )}
        </div>
      ))}
    </article>
  )
}

function induced(findings: LensFinding[], t: Translate): WorldPage {
  const nodes: WorldPage['nodes'] = []
  const edges: WorldPage['edges'] = []
  const summary = {
    contestedCount: 0,
    evidenceCount: 0,
    authorityRanks: [],
    originTaintJson: [],
    citations: []
  }
  for (const f of findings) {
    if (nodes.length + edges.length + 1 + f.requires.length > 350) {
      break
    }
    const node = {
      ...summary,
      id: f.id,
      label: f.label,
      kind: 'entity' as const,
      degree: f.requires.length,
      communityId: 'lens',
      lensBadge: status(f, t),
      editBadge: f.userEdited ? t('investment.lens.edited', 'User edited') : undefined
    }
    nodes.push(node)
    for (const from of f.requires) {
      edges.push({
        ...summary,
        id: `${from}-${f.id}`,
        kind: 'relation',
        from,
        to: f.id,
        label: t('investment.lens.requires', 'Requires')
      })
    }
  }
  return {
    nodes,
    edges,
    generation: 0,
    entityCount: findings.length,
    cursor: null,
    truncated: nodes.length < findings.length,
    collapsed: false,
    restrictedRefs: [],
    hits: [],
    sharedNeighbors: [],
    sharedRelations: [],
    alignedMetrics: []
  }
}

type PanelProps = {
  desk: LensDesk
  submit: (request: LensRequest) => void
  busy: boolean
  display: WorldEvidenceDisplay
}

type GraphProps = PanelProps & { initialIdeaId?: string }
function DependencyGraph({ desk, submit, busy, display, initialIdeaId }: GraphProps) {
  const t = useTranslate()
  const { findings } = desk
  const linked = initialIdeaId
    ? findings.find((f) => f.id === initialIdeaId || f.revisions.at(-1) === initialIdeaId)
    : undefined
  const [selected, select] = useState<WorldSelection | null>()
  const selection =
    selected === undefined && linked ? { kind: 'node' as const, id: linked.id } : (selected ?? null)
  const page = useMemo(() => {
    if (!linked) {
      return induced(findings, t)
    }
    // Keep the linked idea and its dependencies inside the bounded graph.
    const sources = new Set(linked.revisions)
    const priority = (f: LensFinding) => Number(sources.has(f.revisions.at(-1) ?? ''))
    return induced(
      [...findings].sort((a, b) => priority(b) - priority(a)),
      t
    )
  }, [findings, linked, t])
  const labels = useMemo(() => new Map(page.nodes.map((n) => [n.id, n.label])), [page])
  const id =
    selection?.kind === 'edge' ? page.edges.find((e) => e.id === selection.id)?.to : selection?.id
  const fallback = initialIdeaId && !linked ? undefined : findings[0]
  const finding = id ? findings.find((f) => f.id === id) : fallback
  const details = finding && (
    <>
      {evidence(finding, t, display.showRevisions)}
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() => submit({ action: 'watch', computation: finding.id })}
      >
        {t('investment.lens.watch', 'Watch idea')}
      </Button>
    </>
  )
  return (
    <section className="space-y-2 rounded-lg border border-border bg-card p-3.5 text-xs text-card-foreground">
      <h3 className="text-sm font-medium">{t('investment.lens.graph', 'Idea dependencies')}</h3>
      {initialIdeaId && !linked && (
        <p role="status" className="text-muted-foreground">
          {t(
            'investment.lens.unavailableIdea',
            'The linked idea is unavailable in this workspace.'
          )}
        </p>
      )}
      {initialIdeaId && details}
      {!!findings.length && (
        <WorldCanvas
          page={page}
          mode="paths"
          displayLabels={labels}
          selection={selection}
          hasCommunity={false}
          onSelect={select}
          onFocusEntity={(node) => select({ kind: 'node', id: node.id })}
          onDrillDownCommunity={() => {}}
          onExitCommunity={() => select(null)}
        />
      )}
      {!initialIdeaId && details}
    </section>
  )
}

function WatchPanel({ desk, submit, busy, display }: PanelProps) {
  const t = useTranslate()
  const [amount, setAmount] = useState<string>()
  const allocation = Number(amount ?? desk.allocation)
  const enabled =
    Number.isSafeInteger(allocation) &&
    allocation >= Math.max(10, desk.runs * 10) &&
    allocation <= 1000000 &&
    desk.watches.some((w) => !w.unavailable)
  const { delivery } = desk
  const sleep = t('investment.lens.sleep', 'Sleep-Time')
  return (
    <section className="space-y-3 rounded-lg border border-border bg-card p-3.5 text-xs text-card-foreground">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">
          {t('investment.lens.watches', 'Idea watches')} · {desk.watches.length}
        </h3>
        <Badge variant="outline">{t('investment.lens.free', 'Alerts use no AI budget')}</Badge>
      </div>
      {desk.watches.map((w) => (
        <div key={w.id} className="flex items-center justify-between gap-2">
          <div className="min-w-0 space-y-1 break-words">
            <p>{w.label}</p>
            {w.unavailable && (
              <p className="text-status-warning-text">
                {t('investment.lens.watchUnavailable', 'Source unavailable. Alerts are paused.')}
              </p>
            )}
          </div>
          <Button
            size="xs"
            variant="ghost"
            disabled={busy}
            onClick={() => submit({ action: 'stop', id: w.id })}
          >
            {t('investment.lens.stop', 'Stop watching')}
          </Button>
        </div>
      ))}
      {desk.hiddenUpdates && (
        <p role="status" className="text-muted-foreground">
          {t(
            'investment.lens.savedUpdates',
            'Some saved alerts or drafts are hidden. Watch the same idea or follow the same figure and condition again to view evidence that still matches.'
          )}
        </p>
      )}
      {desk.alerts.length > 0 && (
        <div className="space-y-2" role="status">
          <h4 className="font-medium">{t('investment.lens.alerts', 'Falsifier alerts')}</h4>
          {desk.alerts.map((f) => evidence(f, t, display.showRevisions))}
        </div>
      )}
      <div className="space-y-1.5 border-t border-border pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <Switch
            size="compact"
            aria-label={sleep}
            checked={desk.armed}
            disabled={busy || (!desk.armed && !enabled)}
            onCheckedChange={(armed) =>
              submit({
                action: 'sleep',
                armed,
                ...(armed && amount !== undefined ? { allocation } : {})
              })
            }
          />
          <span className="font-medium">{sleep}</span>
          <Badge variant="secondary">
            {t('investment.lens.quota', '{{runs}}/4 · ≤10% · UTC', { runs: desk.runs })}
          </Badge>
          <label className="ml-auto flex items-center gap-2">
            {t('investment.lens.allocation', 'Daily units per profile')}
            <Input
              className="w-20"
              density="compact"
              type="number"
              min={0}
              max={1000000}
              value={amount ?? desk.allocation}
              disabled={desk.armed || busy}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
        </div>
        <p className="text-muted-foreground">
          {t(
            'investment.lens.sleepHint',
            'Follow a figure or watch an idea and set at least 10 units. Each local draft uses 1 unit. Watches and Sleep-Time stop when the app closes.'
          )}
        </p>
      </div>
      {desk.drafts.map((group) => (
        <div
          key={JSON.stringify(group.map((f) => [f.id, f.state, f.revisions]))}
          className="space-y-2"
        >
          <h4 className="font-medium">
            {t('investment.lens.draft', 'Review draft · unpublished')}
          </h4>
          {group.map((f) => evidence(f, t, display.showRevisions))}
        </div>
      ))}
      {delivery && (
        <Button
          size="xs"
          variant="ghost"
          disabled={busy}
          onClick={() => submit({ action: 'dismiss', delivery })}
        >
          {t('investment.lens.dismissUpdates', 'Dismiss all saved alerts and drafts')}
        </Button>
      )}
    </section>
  )
}

export function LensWorkspace({
  workspace,
  display,
  initialIdeaId,
  seed,
  onClose,
  onOpenWorld
}: {
  workspace: string
  display: WorldEvidenceDisplay
  initialIdeaId?: string
  seed: LensComparisonSeed | null
  onClose: () => void
  onOpenWorld?: () => void
}) {
  const t = useTranslate()
  const api = window.api?.loupist
  const [desk, setDesk] = useState<LensDesk>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const generation = useRef(0)
  const selector = `id:${workspace}`
  useEffect(() => {
    if (!api?.lensDesk) {
      return
    }
    const invalidate = () => {
      generation.current++
    }
    const load = () => {
      const ticket = ++generation.current
      void api
        .lensDesk?.({ selector, action: 'read' })
        .then((result) => {
          if (ticket === generation.current) {
            setDesk(result)
            setFailed(false)
          }
        })
        .catch(() => {
          if (ticket === generation.current) {
            setDesk(undefined)
            setFailed(true)
          }
        })
    }
    const off = api.subscribe((n) => {
      if (n.workspace === workspace && n.domain === 'knowledge' && !n.chatKnowledge) {
        if (n.revoked) {
          setDesk(undefined)
        }
        load()
      }
    })
    load()
    return () => {
      invalidate()
      off()
    }
  }, [api, selector, workspace])
  function submit(request: LensRequest) {
    if (!api?.lensDesk || busy) {
      return
    }
    const ticket = ++generation.current
    setBusy(true)
    void api
      .lensDesk({ ...request, selector })
      .then((result) => {
        if (ticket === generation.current) {
          setDesk(result)
          setFailed(false)
        }
      })
      .catch(() => setFailed(true))
      .finally(() => setBusy(false))
  }
  const panel = desk && { desk, submit, busy, display }
  const graph = panel && (initialIdeaId || panel.desk.findings.length > 0) && (
    <DependencyGraph key={initialIdeaId ?? workspace} {...panel} initialIdeaId={initialIdeaId} />
  )
  return (
    <div className="min-w-0 space-y-3">
      {initialIdeaId && graph}
      <LensCompareMatrix
        key={seed?.subjectId ?? workspace}
        workspace={workspace}
        display={display}
        seed={seed}
        onClose={onClose}
        onOpenWorld={onOpenWorld}
        submit={desk ? submit : undefined}
        busy={busy}
      />
      {(failed || desk?.refreshFailed) && (
        <p role="alert" className="text-xs text-muted-foreground">
          {t(
            'investment.lens.failed',
            'Could not refresh Lens. Check local Knowledge access and try again.'
          )}
        </p>
      )}
      {panel && <WatchPanel {...panel} />}
      {!initialIdeaId && graph}
    </div>
  )
}
