import type { Program, ProgramRun } from '../../shared/rpc-contract/program-params'
import { requireThat } from './contract'

export function readPrograms(body: Buffer | null): StoredProgram[] {
  if (!body) {
    return []
  }
  const saved = JSON.parse(body.toString())
  requireThat(
    (saved?.schemaVersion === undefined || saved.schemaVersion === 1) &&
      Array.isArray(saved?.items),
    'invalid'
  )
  return saved.items
}

export type StoredProgram = Program & { approvedDigest?: string }
export function programView(
  { approvedDigest, ...p }: StoredProgram,
  entry?: {
    child?: { snapshot(finished: boolean, includeLog: boolean): ProgramRun }
    next?: number
  },
  log = false
): Program {
  const last = entry?.child?.snapshot(false, log) ?? p.last
  return {
    ...p,
    autoStart: !!approvedDigest,
    next: entry?.next,
    status:
      p.status === 'modified'
        ? 'modified'
        : entry?.child
          ? 'running'
          : entry?.next && p.status !== 'error'
            ? 'waiting'
            : p.status,
    last: last && !log ? { ...last, log: '' } : last
  }
}
