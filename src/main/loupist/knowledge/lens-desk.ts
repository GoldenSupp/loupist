import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { parseComparison } from '../../../shared/lens-perspective'
import {
  dimensions,
  readFigures,
  type LensDesk,
  type LensFinding,
  type LensRequest
} from '../../../shared/loupist/lens'
import type { WorldPage, WorldQuery } from '../../../shared/loupist/world-query'
import { key, requireThat } from '../contract'
import { ideaWatchChange, observationIdea, watchDigest, type WatchCursor } from '../lens/idea-watch'
import { sleepBudget, sleepBudgetRecord } from '../lens/sleep-budget'
import type { StorageClient } from '../storage/client'

export const deskRequest = lazyZodSchema(() => {
  const selector = z.string().min(1).max(4096)
  const hash = z.string().regex(/^[a-f0-9]{64}$/)
  return z.discriminatedUnion('action', [
    z.strictObject({ selector, action: z.literal('read') }),
    z.strictObject({ selector, action: z.literal('watch'), computation: hash }),
    z.strictObject({
      selector,
      action: z.literal('follow'),
      entity: hash,
      revision: hash,
      counter: z
        .string()
        .max(131)
        .refine((s) => !!parseComparison(s))
    }),
    z.strictObject({ selector, action: z.literal('stop'), id: hash }),
    z.strictObject({
      selector,
      action: z.literal('dismiss'),
      delivery: z.strictObject({
        alertsVersion: z.int().nonnegative(),
        briefsVersion: z.int().nonnegative()
      })
    }),
    z.strictObject({
      selector,
      action: z.literal('sleep'),
      armed: z.boolean(),
      allocation: z.int().min(0).max(1000000).optional()
    })
  ])
})

type Watch = { id: string; label: string } & (
  | { computation: string }
  | { entity: string; dimension: string; counter: string }
)
type Sources = {
  current: () => boolean
  query: (q: WorldQuery) => Promise<WorldPage>
  ideas: () => Promise<{ seq: number; findings: LensFinding[] }>
  changed: (alert: boolean) => void
}

export function lensDesk(
  storage: Pick<StorageClient, 'read' | 'write'>,
  scope: string,
  source: Sources
) {
  const watches = new Map<string, Watch>()
  const record = { family: 'idea_watch', scope } as const
  let armed = false
  let epoch = 0
  let refreshFailed = false
  let queue = Promise.resolve()
  function revoke() {
    epoch++
    watches.clear()
    refreshFailed = false
    armed = false
  }
  function run(command: LensRequest | { action: 'tick' | 'commit' }): Promise<LensDesk> {
    if (command.action === 'stop' || (command.action === 'sleep' && !command.armed)) {
      epoch++
      if (command.action === 'sleep' || watches.size <= 1) {
        armed = false
      }
      if (command.action === 'stop') {
        watches.delete(command.id)
        if (!watches.size) {
          refreshFailed = false
        }
      }
    }
    const turn = epoch
    const current = () => source.current() && turn === epoch
    const check = () => requireThat(current(), 'denied')
    const work = queue.then(async () => {
      check()
      const { action } = command
      const figures = new Map<string, ReturnType<typeof readFigures>>()
      function read(entity: string) {
        let pending = figures.get(entity)
        if (!pending) {
          pending = readFigures(
            (request) => {
              check()
              return source.query(request)
            },
            [entity]
          )
          figures.set(entity, pending)
        }
        return pending
      }
      const needIdeas =
        action === 'read' ||
        action === 'watch' ||
        [...watches.values()].some((w) => 'computation' in w)
      const { seq, findings } = needIdeas ? await source.ideas() : { seq: 0, findings: [] }
      check()
      if (action === 'follow' || action === 'watch') {
        requireThat(watches.size < 32, 'too_many_watches')
        if (action === 'follow') {
          const { entity, revision, counter } = command
          const hit = (await read(entity)).hits.find(
            (h) => h.fromId === entity && h.revisionId === revision
          )
          check()
          requireThat(hit, 'stale')
          const dimension = dimensions(hit)
          const id = key('lens.watch', scope, entity, dimension, counter)
          const m = hit.observation.measurement
          const label = [
            hit.from,
            hit.citation.cell?.label ?? m.metric,
            hit.title,
            m.basis,
            m.measurementScope,
            m.unit,
            typeof m.denomination === 'object' ? m.denomination.currency : '',
            counter
          ]
            .filter(Boolean)
            .join(' · ')
          watches.set(id, { id, label, entity, dimension, counter })
        } else {
          const { computation } = command
          const idea = findings.find((f) => f.id === computation)
          requireThat(idea, 'stale')
          const id = key('lens.watch', scope, computation)
          watches.set(id, { id, label: idea.label, computation })
        }
      }
      const active: LensFinding[] = []
      const unavailable = new Set<string>()
      let fresh = false
      const { body, version } = await storage.read(record, current)
      check()
      const cursors: Record<string, WatchCursor> = body ? JSON.parse(body.toString()) : {}
      let dirty = false
      if (action === 'dismiss' || action === 'stop') {
        if (action === 'dismiss') {
          requireThat(version === command.delivery.alertsVersion, 'stale')
        }
        for (const [id, cursor] of Object.entries(cursors)) {
          if (cursor.unread && (action === 'dismiss' || command.id === id)) {
            cursor.unread = false
            dirty = true
          }
        }
      }
      for (const watch of watches.values()) {
        const { id, label } = watch
        let sequence = seq
        let finding: LensFinding | undefined
        if ('entity' in watch) {
          try {
            const { hits, generation } = await read(watch.entity)
            const matched = hits.filter(
              (h) => h.fromId === watch.entity && dimensions(h) === watch.dimension
            )
            if (matched.length) {
              finding = observationIdea(id, label, watch.counter, matched)
              sequence = generation
            }
          } catch (error) {
            // Withdrawing the last observation can also remove the entity.
            if (!(error instanceof Error && error.message === 'missing')) {
              throw error
            }
          }
        } else {
          const idea = findings.find((f) => f.id === watch.computation)
          if (idea) {
            finding = { ...idea, id }
          }
        }
        check()
        if (!finding) {
          unavailable.add(id)
          continue
        }
        active.push(finding)
        const next = ideaWatchChange(cursors[id], sequence, finding)
        if (next) {
          dirty = true
          cursors[id] = next.cursor
          if (next.alert) {
            fresh = true
          }
        }
      }
      let alertsVersion = version
      if (dirty) {
        const guard =
          action === 'dismiss'
            ? { ...sleepBudgetRecord, version: command.delivery.briefsVersion }
            : undefined
        const saved = await storage.write(
          record,
          version,
          Buffer.from(JSON.stringify(cursors)),
          current,
          { guard }
        )
        alertsVersion = saved.version
        check()
      }
      const alerts = active.filter(
        (f) => cursors[f.id]?.unread && cursors[f.id].digest === watchDigest(f)
      )
      const unread = Object.values(cursors).filter((cursor) => cursor.unread).length
      if (fresh) {
        source.changed(true)
      }
      const { allocation, runs, draft, drafts, hidden, briefsVersion } = await sleepBudget(
        storage,
        current,
        {
          scope,
          findings: active,
          run: action === 'tick' && armed,
          allocation: action === 'sleep' ? command.allocation : undefined,
          dismiss: action === 'dismiss' ? command.delivery.briefsVersion : undefined,
          stop: action === 'stop' ? command.id : undefined
        }
      )
      check()
      if (action === 'sleep') {
        armed = command.armed && allocation >= 10 && watches.size > 0
      }
      if (draft || (action !== 'read' && action !== 'tick' && !fresh)) {
        source.changed(false)
      }
      const delivery =
        unread || drafts.length || hidden ? { alertsVersion, briefsVersion } : undefined
      return {
        findings,
        watches: [...watches.values()].map(({ id, label }) => ({
          id,
          label,
          ...(unavailable.has(id) ? { unavailable: true } : {})
        })),
        alerts,
        drafts,
        delivery,
        hiddenUpdates: hidden || unread > alerts.length,
        refreshFailed,
        armed,
        allocation,
        runs
      }
    })
    queue = work.then(
      () => {},
      () => {}
    )
    return work
  }
  async function refresh(action: 'tick' | 'commit') {
    if (!source.current()) {
      revoke()
    }
    if (!watches.size) {
      return
    }
    const turn = epoch
    let failed = false
    try {
      await run({ action })
    } catch {
      failed = true
    }
    if (!source.current()) {
      revoke()
    } else if (turn === epoch && failed !== refreshFailed) {
      refreshFailed = failed
      source.changed(false)
    }
  }
  return { run, revoke, refresh }
}
