import { randomUUID } from 'node:crypto'
import type { BrowserWindow } from 'electron'
import type { WorldEdit, WorldRevision } from '../../../shared/world-editor'
import type { WorldProcessingIPCResult } from '../../../shared/world-processing-ipc'
import { requireThat } from '../contract'
import type { WorldContext } from '../desktop-knowledge-graph'
import { confirmExtraction } from './consent'
import { inspectWorld } from './publisher'
import {
  checkCompletion,
  parseProposal,
  processingBody,
  sourceRevision,
  type Review,
  type Trace
} from './proposal'

type Access = <T>(use: (context: WorldContext) => Promise<T>) => Promise<T>
type Snapshot = { head: string; revisions: WorldRevision[] }

export function connectExtraction(
  window: BrowserWindow,
  access: Access,
  snapshot: () => Snapshot | undefined
) {
  let running: { requestId: string; stop: AbortController; started: boolean } | undefined
  let changing = false
  let proposal: Trace | undefined

  async function process(value: unknown): Promise<WorldProcessingIPCResult> {
    const body = processingBody.safeParse(value)
    if (!body.success) {
      return { ok: false, reason: 'invalid' }
    }
    const command = body.data
    const current = snapshot()
    if (!current) {
      return { ok: false, reason: 'unavailable' }
    }
    const attempt =
      command.op === 'run'
        ? { requestId: command.request.requestId, stop: new AbortController(), started: false }
        : undefined
    if (command.op === 'configure' || attempt) {
      if (changing || running || proposal) {
        return { ok: false, reason: 'stale' }
      }
      if (attempt) {
        running = attempt
      } else {
        changing = true
      }
    }
    const cancel =
      command.op === 'cancel' && running?.requestId === command.requestId ? running : undefined
    cancel?.stop.abort()
    try {
      return await access<WorldProcessingIPCResult>(async (context) => {
        const { worldProcessor } = await import('../processing/desktop')
        context.check()
        if (command.op === 'state') {
          return { ok: true, state: await worldProcessor.state(context) }
        }
        if (command.op === 'configure') {
          return {
            ok: true,
            state: await worldProcessor.configure(context, command.preference, command.revision)
          }
        }
        if (command.op === 'discard') {
          requireThat(proposal?.proposalId === command.proposalId, 'stale')
          proposal = undefined
          return { ok: true, state: await worldProcessor.state(context) }
        }
        if (command.op === 'cancel') {
          if (proposal?.requestId === command.requestId) {
            proposal = undefined
          }
          if (cancel?.started) {
            try {
              await worldProcessor.cancel(context, command.requestId)
            } catch {
              context.check()
            }
          }
          return { ok: true, state: await worldProcessor.state(context) }
        }

        const { request, previousRevisionId, title } = command
        requireThat(
          attempt &&
            (!previousRevisionId ||
              current.revisions.some(
                (row) => row.revisionId === previousRevisionId && row.current
              )),
          'stale'
        )
        const signal = AbortSignal.any([context.signal, attempt.stop.signal])
        const check = () => {
          context.check()
          signal.throwIfAborted()
          requireThat(running === attempt && current.head === snapshot()?.head, 'stale')
        }
        const verify = async () => {
          check()
          requireThat((await inspectWorld(context)) === current.head, 'stale')
          check()
        }
        check()
        const state = await worldProcessor.state(context)
        check()
        const route = state.preference
        if (!route || state.status === 'unavailable' || state.status === 'disabled') {
          return { ok: true, state }
        }
        requireThat(
          state.revision === request.revision &&
            state.status !== 'running' &&
            state.requestId !== request.requestId,
          'stale'
        )
        await verify()
        if (!(await confirmExtraction(window, context, route, request, signal))) {
          return { ok: false, reason: 'cancelled' }
        }
        check()
        attempt.started = true
        const result = await worldProcessor.run(
          context,
          request,
          (text, delivery) => {
            check()
            delivery.throwIfAborted()
            return parseProposal(text)
          },
          verify
        )
        check()
        if (!result.draft) {
          return { ok: true, state: result.state }
        }
        await verify()
        requireThat(result.state.runId, 'stale')
        const trace: Trace = {
          proposalId: randomUUID(),
          requestId: request.requestId,
          runId: result.state.runId,
          revision: request.revision,
          route,
          labels: result.draft,
          head: current.head,
          sourceRevision: sourceRevision({ ...request, title, previousRevisionId })
        }
        checkCompletion(await worldProcessor.state(context), trace)
        check()
        proposal = trace
        return {
          ok: true,
          state: result.state,
          draft: { proposalId: trace.proposalId, ...trace.labels }
        }
      })
    } catch (error) {
      if (attempt?.stop.signal.aborted) {
        return { ok: false, reason: 'cancelled' }
      }
      return {
        ok: false,
        reason:
          error instanceof Error && ['stale', 'conflict'].includes(error.message)
            ? 'stale'
            : 'unavailable'
      }
    } finally {
      if (attempt && running === attempt) {
        running = undefined
      }
      if (command.op === 'configure') {
        changing = false
      }
    }
  }

  function review(edit: WorldEdit, proposalId?: string): Review | undefined {
    requireThat(!running && !changing, 'stale')
    if (!proposal) {
      // A lost reply may only recover an identical, already committed receipt.
      return proposalId ? { proposalId } : undefined
    }
    requireThat(
      edit.op === 'save' &&
        proposalId === proposal.proposalId &&
        sourceRevision(edit) === proposal.sourceRevision,
      'stale'
    )
    return { proposalId, trace: proposal }
  }
  async function recheck(context: WorldContext, trace: Trace) {
    const { worldProcessor } = await import('../processing/desktop')
    requireThat(proposal === trace, 'stale')
    checkCompletion(await worldProcessor.state(context), trace)
    context.check()
    requireThat(proposal === trace, 'stale')
  }
  return {
    process,
    review,
    recheck,
    busy: () => !!running || changing,
    clear: () => {
      proposal = undefined
    }
  }
}
