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
import { key, requireThat } from '../../aie/contract'
import { ideaWatchChange, observationIdea, type WatchCursor } from '../../aie/lens/idea-watch'
import { sleepBudget } from '../../aie/lens/sleep-budget'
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
  let alerts: LensFinding[] = []
  let drafts: LensFinding[][] = []
  let queue = Promise.resolve()
  function revoke() {
    epoch++
    watches.clear()
    alerts = []
    drafts = []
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
        alerts = alerts.filter((a) => a.id !== command.id)
        drafts = drafts.filter((group) => !group.some((a) => a.id === command.id))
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
      const fresh: LensFinding[] = []
      if (watches.size) {
        const { body, version } = await storage.read(record, current)
        const cursors: Record<string, WatchCursor> = body ? JSON.parse(body.toString()) : {}
        let dirty = false
        for (const watch of watches.values()) {
          const { id, label } = watch
          let sequence = seq
          let finding: LensFinding | undefined
          if ('entity' in watch) {
            const { hits, generation } = await read(watch.entity)
            const matched = hits.filter(
              (h) => h.fromId === watch.entity && dimensions(h) === watch.dimension
            )
            finding = observationIdea(id, label, watch.counter, matched)
            sequence = generation
          } else {
            const idea = findings.find((f) => f.id === watch.computation)
            if (idea) {
              finding = { ...idea, id }
            }
          }
          check()
          if (!finding) {
            continue
          }
          active.push(finding)
          const next = ideaWatchChange(cursors[id], sequence, finding)
          if (next) {
            dirty = true
            cursors[id] = next.cursor
            if (next.alert) {
              fresh.push(finding)
            }
          }
        }
        if (dirty) {
          await storage.write(record, version, Buffer.from(JSON.stringify(cursors)), current)
          check()
        }
      }
      const visible = (item: LensFinding) =>
        active.some(
          (f) => f.id === item.id && item.revisions.every((rev) => f.revisions.includes(rev))
        )
      alerts = [
        ...fresh,
        ...alerts.filter((item) => visible(item) && !fresh.some((f) => f.id === item.id))
      ].slice(0, 32)
      drafts = drafts.filter((d) => d.every(visible))
      if (fresh.length) {
        source.changed(true)
      }
      const change =
        action === 'sleep' && command.allocation !== undefined
          ? { allocation: command.allocation }
          : action === 'tick' && armed
            ? { scope, findings: active }
            : undefined
      const { allocation, runs, draft } = await sleepBudget(storage, current, change)
      check()
      if (action === 'sleep') {
        armed = command.armed && allocation >= 10 && watches.size > 0
      }
      if (draft) {
        drafts = [draft, ...drafts].slice(0, 4)
      }
      if (draft || (action !== 'read' && action !== 'tick' && !fresh.length)) {
        source.changed(false)
      }
      return {
        findings,
        watches: [...watches.values()].map(({ id, label }) => ({ id, label })),
        alerts,
        drafts,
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
  function refresh(action: 'tick' | 'commit') {
    if (!source.current()) {
      revoke()
    }
    if (watches.size) {
      return run({ action }).then(
        () => {},
        () => {
          if (!source.current()) {
            revoke()
          }
        }
      )
    }
    return Promise.resolve()
  }
  return { run, revoke, refresh }
}
