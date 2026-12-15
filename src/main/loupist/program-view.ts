import type { Program, ProgramRun } from '../../shared/rpc-contract/program-params'
export function programView(
  p: Program,
  entry?: {
    child?: { snapshot(finished: boolean, includeLog: boolean): ProgramRun }
    next?: number
  },
  log = false
): Program {
  const last = entry?.child?.snapshot(false, log) ?? p.last
  return {
    ...p,
    next: entry?.next,
    status: entry?.child ? 'running' : entry?.next && p.status !== 'error' ? 'waiting' : p.status,
    last: last && !log ? { ...last, log: '' } : last
  }
}
