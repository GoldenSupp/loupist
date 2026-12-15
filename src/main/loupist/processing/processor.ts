import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual as same } from 'node:util'
import { z } from 'zod'
import { WORLD_SOURCE_BYTES } from '../../../shared/world-editor'
import type {
  WorldProcessingPreference,
  WorldProcessingRequest,
  WorldProcessingResult,
  WorldProcessingRoute,
  WorldProcessingState
} from '../../../shared/world-processing'
import { key, requireThat } from '../contract'
import type { WorldContext } from '../desktop-knowledge-graph'
import { binding } from './binding'
import { processingDigest, processingPrompt, processingRevision, proposal, route } from './contract'
import type { ProcessingSnapshot } from './settings'

export type Execution = {
  route: WorldProcessingRoute
  prompt: string
  signal: AbortSignal
  beforeSend(): Promise<void>
}
export type Capability = {
  choices: WorldProcessingRoute[]
  stamp: string
  reason?: WorldProcessingState['reason']
  signal?: AbortSignal
  check?(): void
  execute(input: Execution): Promise<string>
}

type Active = {
  caller: string
  requestId: string
  runId: string
  stop: AbortController
  settled: Promise<void>
}
type Bound = ReturnType<typeof binding>
export function createWorldProcessor(
  resolve: (context: WorldContext) => Promise<Capability>,
  configurationLifetime: () => AbortSignal
) {
  const active = new Map<string, Active>()
  const bind = (context: WorldContext) => binding(context, configurationLifetime())
  const changing = new Set<string>()

  function present(
    bound: Bound,
    snapshot: ProcessingSnapshot,
    capability: Capability,
    reviewing = false
  ): WorldProcessingState {
    bound.check()
    const { preference } = snapshot
    const receipt = reviewing ? snapshot.selected : snapshot.last
    const { stamp, choices } = capability
    const state = {
      preference: preference?.route ?? null,
      choices,
      revision: processingRevision(snapshot, stamp)
    }
    const running = active.get(bound.owner)
    if (!reviewing && running && running.caller === bound.caller && !running.stop.signal.aborted) {
      return { ...state, status: 'running', requestId: running.requestId, runId: running.runId }
    }
    if (!preference) {
      return { ...state, status: 'disabled', reason: capability.reason }
    }
    const reason =
      capability.reason ??
      (preference.configuration !== snapshot.configuration
        ? 'host'
        : !choices.some((choice) => same(preference.route, choice))
          ? 'model'
          : preference.stamp !== stamp
            ? 'account'
            : undefined)
    if (reason) {
      return { ...state, status: 'unavailable', reason }
    }
    if (receipt) {
      return {
        ...state,
        status: receipt.status,
        runId: receipt.runId,
        requestId: receipt.requestId
      }
    }
    return { ...state, status: 'ready' }
  }

  async function state(context: WorldContext, runId?: string) {
    const bound = bind(context)
    const snapshot = await bound.access({ op: 'read', runId })
    return present(bound, snapshot, await resolve(context), runId !== undefined)
  }

  async function reviews(context: WorldContext, runs: string[]) {
    const bound = bind(context)
    const capability = await resolve(context)
    const states = new Map<string, WorldProcessingState>()
    for (const runId of runs) {
      const snapshot = await bound.access({ op: 'read', runId })
      states.set(runId, present(bound, snapshot, capability, true))
    }
    capability.check?.()
    return states
  }

  async function configure(
    context: WorldContext,
    input: WorldProcessingPreference,
    expected: string
  ) {
    const preference = route.nullable().parse(input)
    const bound = bind(context)
    const { owner } = bound
    requireThat(!changing.has(owner), 'conflict')
    changing.add(owner)
    try {
      const previous = await bound.access()
      const capability = await resolve(context)
      const { stamp, choices } = capability
      requireThat(expected === processingRevision(previous, stamp), 'stale')
      requireThat(
        !preference || (!capability.reason && choices.some((choice) => same(choice, preference))),
        'unavailable'
      )
      if (preference) {
        capability.check?.()
      }
      bound.check()
      active.get(owner)?.stop.abort()
      const snapshot = await bound.access({
        op: 'configure',
        revision: previous.revision,
        preference: preference
          ? { route: preference, stamp, configuration: previous.configuration }
          : null
      })
      return present(bound, snapshot, await resolve(context))
    } finally {
      changing.delete(owner)
    }
  }

  async function cancel(context: WorldContext, requestId: string) {
    const { owner, caller } = bind(context)
    const running = active.get(owner)
    requireThat(running && running.caller === caller && running.requestId === requestId, 'stale')
    running.stop.abort()
    await running.settled
    return state(context)
  }

  async function run<T>(
    context: WorldContext,
    input: WorldProcessingRequest,
    deliver: (text: string, signal: AbortSignal) => T,
    beforeSend?: () => Promise<void>
  ): Promise<WorldProcessingResult<T>> {
    const request = z
      .strictObject({
        requestId: z.uuidv4(),
        revision: z.string().regex(/^[a-f0-9]{64}$/),
        source: z.string().max(WORLD_SOURCE_BYTES),
        start: z.int().nonnegative(),
        end: z.int().positive()
      })
      .parse(input)
    const { requestId, source, start, end } = request
    const selected = source.slice(start, end)
    requireThat(
      source.isWellFormed() &&
        Buffer.byteLength(source) <= WORLD_SOURCE_BYTES &&
        end <= source.length &&
        selected.isWellFormed() &&
        selected.trim(),
      'invalid'
    )
    const bound = bind(context)
    const { owner, caller } = bound
    requireThat(!active.has(owner) && !changing.has(owner), 'conflict')
    const runId = randomUUID()
    const stop = new AbortController()
    const settled = Promise.withResolvers<void>()
    active.set(owner, { caller, requestId, runId, stop, settled: settled.promise })
    try {
      const snapshot = await bound.access()
      const capability = await resolve(context)
      const { preference, revision } = snapshot
      const { stamp } = capability
      const signal = AbortSignal.any([
        bound.signal,
        stop.signal,
        AbortSignal.timeout(90000),
        ...(capability.signal ? [capability.signal] : [])
      ])
      function check() {
        bound.check()
        signal.throwIfAborted()
        capability.check?.()
        requireThat(!changing.has(owner), 'stale')
      }
      const current = async () => {
        check()
        const latest = await bound.access({ op: 'read', runId })
        const now = await resolve(context)
        check()
        requireThat(
          latest.revision === revision &&
            latest.selected?.runId === runId &&
            now.stamp === stamp &&
            !now.reason &&
            now.choices.some((option) => same(option, preference?.route)),
          'stale'
        )
      }
      check()
      requireThat(request.revision === processingRevision(snapshot, stamp), 'stale')
      requireThat(
        preference &&
          preference.configuration === snapshot.configuration &&
          preference.stamp === stamp &&
          !capability.reason &&
          capability.choices.some((option) => same(option, preference.route)),
        'unavailable'
      )
      const digest = processingDigest(context.identity, request, preference.route, runId)
      await bound.access({ op: 'reserve', requestId, runId, digest, revision })
      let sent = false
      let received = false
      let draft: T
      let resultHash: string
      try {
        check()
        const text = await capability.execute({
          route: preference.route,
          signal,
          prompt: processingPrompt(runId, selected),
          async beforeSend() {
            requireThat(!sent, 'conflict')
            await beforeSend?.()
            await current()
            check()
            sent = true
          }
        })
        requireThat(sent, 'unverified')
        await current()
        check()
        received = true
        const triple = proposal(runId, text)
        if (!triple) {
          const done = await bound.access({ op: 'finish', revision, runId, status: 'no_evidence' })
          check()
          active.delete(owner)
          return { state: present(bound, done, capability, true) }
        }
        resultHash = key('processing.proposal', triple)
        draft = deliver(JSON.stringify(triple), signal)
        requireThat(!(draft instanceof Promise) && draft !== undefined, 'invalid')
        check()
      } catch {
        bound.check()
        const status = stop.signal.aborted ? 'cancelled' : sent && !received ? 'unknown' : 'failed'
        const final = await bound.access({ op: 'finish', revision, runId, status })
        const refreshed = await resolve(context)
        active.delete(owner)
        const state = present(bound, final, refreshed, true)
        if (!sent && !stop.signal.aborted && !refreshed.reason) {
          return { state: { ...state, status: 'unavailable', reason: 'host' } }
        }
        return { state }
      }
      const completed = await bound.access({
        op: 'finish',
        revision,
        runId,
        status: 'completed',
        proposal: resultHash
      })
      await current()
      check()
      active.delete(owner)
      return { state: present(bound, completed, capability, true), draft }
    } finally {
      settled.resolve()
      if (active.get(owner)?.runId === runId) {
        active.delete(owner)
      }
    }
  }
  return { state, reviews, configure, cancel, run }
}
