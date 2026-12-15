import { programView } from './program-view'
import { randomUUID } from 'node:crypto'
import { nextTime, programClock } from './program-schedule'
import type {
  Program,
  ProgramControl,
  ProgramRequest
} from '../../shared/rpc-contract/program-params'
import { requireThat } from '../aie/contract'
import type { StorageClient } from './storage/client'
import type { Access } from './workspace-access'
import { launch, programTarget } from './program-process'

type Owner = Pick<Access, 'scope' | 'workspace' | 'cwd' | 'current'>
type Active = {
  owner: Owner
  item: Program
  digest: string
  next?: number
  child?: ReturnType<typeof launch>
}

export function localPrograms(
  storage: StorageClient,
  changed: (workspace: string) => void,
  approveMutable?: (program: Program) => Promise<boolean>
) {
  const active = new Map<string, Active>()
  const queues = new Map<string, Promise<unknown>>()
  let closed = false
  const clock = programClock(() => active.values(), tick)
  function enqueue<T>(scope: string, work: () => Promise<T>) {
    const task = (queues.get(scope) ?? Promise.resolve()).then(work, work)
    queues.set(scope, task)
    const release = () => {
      if (queues.get(scope) === task) {
        queues.delete(scope)
      }
    }
    void task.then(release, release)
    return task
  }
  async function load(owner: Owner) {
    const row = { family: 'programs' as const, scope: owner.scope }
    const { version, body } = await storage.read(row, owner.current)
    const items: Program[] = body ? JSON.parse(body.toString()).items : []
    const save = async () => {
      await storage.write(
        row,
        version,
        Buffer.from(JSON.stringify({ workspace: owner.workspace, items })),
        owner.current
      )
      changed(owner.workspace)
    }
    return { items, save }
  }
  const key = (owner: Owner, id: string) => `${owner.scope}:${id}`
  function forget(entry: Active) {
    active.delete(key(entry.owner, entry.item.id))
    clock.update()
  }
  async function halt(entry: Active) {
    entry.next = undefined
    const { child, item } = entry
    if (child) {
      requireThat(await child.stop(), 'termination_failed')
      await child.done
      item.last = child.snapshot(true)
      entry.child = undefined
    }
    item.status = 'stopped'
    forget(entry)
    changed(entry.owner.workspace)
  }
  async function record(entry: Active) {
    const { items, save } = await load(entry.owner)
    const p = items.find((p) => p.id === entry.item.id && p.revision === entry.item.revision)
    requireThat(p, 'stale')
    p.last = entry.item.last
    p.status = entry.item.status
    await save()
  }
  function run(entry: Active, cwd: string) {
    const { owner, item } = entry
    requireThat(!closed && owner.current(), 'denied')
    const child = launch(item, cwd, owner.workspace)
    entry.child = child
    changed(owner.workspace)
    const finish = (failed: boolean) =>
      enqueue(owner.scope, async () => {
        if (entry.child !== child) {
          return
        }
        entry.child = undefined
        item.last = child.snapshot(true)
        item.status = !failed && (closed || item.last.exitCode === 0) ? 'stopped' : 'error'
        if (failed || closed) {
          entry.next = undefined
        }
        if (!entry.next) {
          forget(entry)
        } else {
          clock.update()
        }
        try {
          await record(entry)
        } catch {
          forget(entry)
          changed(owner.workspace)
        }
      })
    void child.done.then(
      () => finish(false),
      () => finish(true)
    )
  }
  async function due(entry: Active, now: number) {
    const { owner, item } = entry
    if (active.get(key(owner, item.id)) !== entry || closed) {
      return
    }
    if (!owner.current()) {
      return halt(entry)
    }
    if (entry.child || !entry.next || entry.next > now) {
      return
    }
    const target = await programTarget(owner.cwd, item, true).catch(() => null)
    if (!target || target.digest !== entry.digest) {
      forget(entry)
      item.status = 'modified'
      await record(entry)
      return
    }
    entry.next = nextTime(item, now)
    run(entry, target.cwd)
  }
  let ticking = false
  async function tick(now = Date.now()) {
    if (ticking || closed) {
      return
    }
    ticking = true
    try {
      await Promise.all(
        [...active.values()].map((entry) =>
          enqueue(entry.owner.scope, async () => {
            try {
              await due(entry, now)
            } catch {
              if (active.get(key(entry.owner, entry.item.id)) === entry) {
                await halt(entry)
              }
            }
          })
        )
      )
    } finally {
      ticking = false
    }
  }
  async function dispatch(
    owner: Owner,
    req: ProgramRequest | ProgramControl,
    confirm?: () => void
  ): Promise<Program[]> {
    requireThat(!closed && owner.current(), 'denied')
    const { items, save } = await load(owner)
    const view = (p: Program, log = false) => programView(p, active.get(key(owner, p.id)), log)
    if (req.program === 'list') {
      return items.map((p) => view(p))
    }
    if (req.program === 'register') {
      requireThat(items.length < 64, 'program_limit')
      const p: Program = {
        ...req.definition,
        id: randomUUID(),
        revision: randomUUID(),
        status: 'stopped'
      }
      if (p.kind === 'daemon') {
        delete p.schedule
      }
      nextTime(p, Date.now())
      const target = await programTarget(owner.cwd, p, false)
      p.file = target.file
      p.mutable = target.mutable
      items.push(p)
      await save()
      return [p]
    }
    const p = items.find((item) => item.id === req.id)
    requireThat(p, 'unknown_program')
    const entry = active.get(key(owner, p.id))
    if (req.program === 'edit' || req.program === 'remove' || req.program === 'stop') {
      const expected = 'revision' in req ? req.revision : req.expectedRevision
      requireThat(expected === p.revision && (!entry || entry.item.revision === expected), 'stale')
    }
    switch (req.program) {
      case 'show':
      case 'logs':
        return [view(p, req.program === 'logs')]
      case 'stop':
        if (entry) {
          await halt(entry)
          await record(entry)
          return [view(entry.item)]
        }
        return [view(p)]
      case 'remove':
        if (entry) {
          await halt(entry)
        }
        items.splice(items.indexOf(p), 1)
        await save()
        return []
      case 'edit': {
        Object.assign(p, req.changes, { revision: randomUUID(), status: 'stopped' })
        if (p.kind === 'daemon') {
          delete p.schedule
        }
        nextTime(p, Date.now())
        const target = await programTarget(owner.cwd, p, false)
        p.file = target.file
        p.mutable = target.mutable
        if (entry) {
          await halt(entry)
        }
        delete p.last
        await save()
        return [p]
      }
      case 'restart':
      case 'run':
      case 'start': {
        requireThat(confirm && p.revision === req.revision, 'stale')
        requireThat(!entry?.child || req.program === 'restart', 'running')
        const target = await programTarget(owner.cwd, p, true)
        confirm()
        requireThat(!closed && owner.current(), 'denied')
        if (target.mutable) {
          requireThat(
            approveMutable && (await approveMutable({ ...p, file: target.file })),
            'approval_required'
          )
          confirm()
          requireThat((await programTarget(owner.cwd, p, true)).digest === target.digest, 'stale')
        }
        requireThat(!closed && owner.current(), 'denied')
        const armed = entry?.digest === target.digest ? entry.next : undefined
        if (entry) {
          await halt(entry)
        }
        const next = req.program === 'run' ? armed : nextTime(p, Date.now())
        const approved: Active = { owner, item: p, digest: target.digest, next }
        p.status = 'stopped'
        p.file = target.file
        p.mutable = target.mutable
        await save()
        confirm()
        requireThat(!closed && owner.current(), 'denied')
        if (!next || req.program === 'run') {
          run(approved, target.cwd)
        }
        active.set(key(owner, p.id), approved)
        clock.update()
        changed(owner.workspace)
        return [view(p)]
      }
    }
  }
  return {
    request: (owner: Owner, req: ProgramRequest) =>
      enqueue(owner.scope, () => dispatch(owner, req)),
    control: (owner: Owner, req: ProgramControl, confirm: () => void) =>
      enqueue(owner.scope, () => dispatch(owner, req, confirm)),
    tick,
    async close() {
      closed = true
      clock.close()
      // Begin termination immediately, even if a storage request is still queued.
      for (const entry of active.values()) {
        void entry.child?.stop()
      }
      await Promise.allSettled(queues.values())
      await Promise.all(
        [...active.values()].map((entry) =>
          enqueue(entry.owner.scope, async () => {
            if (active.get(key(entry.owner, entry.item.id)) !== entry) {
              return
            }
            await halt(entry)
            if (entry.owner.current()) {
              await record(entry)
            }
          })
        )
      )
    }
  }
}
