import { randomUUID } from 'node:crypto'
import { WORLD_SOURCE_BYTES } from '../../../shared/world-editor'
import type {
  WorldProcessingPreference,
  WorldProcessingRequest,
  WorldProcessingResult,
  WorldProcessingState
} from '../../../shared/world-processing'
import { key, requireThat } from '../contract'
import type { WorldContext } from '../desktop-knowledge-graph'
import { mentionsEndpoints } from '../world/relationship'
import { binding } from './binding'
import {
  processingDigest,
  processingPrompt,
  processingRevision,
  proposal,
  route,
  runRequest,
  stripRouteCatalog
} from './contract'
import type { ProcessingSnapshot } from './settings'

import { hasChoice, selection, type Capability } from './automatic'
export type { Capability, Execution } from './automatic'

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
    const { preference, stamp, choices } = selection(snapshot, capability)
    const receipt = reviewing ? snapshot.selected : snapshot.last
    const state = {
      automatic: snapshot.automatic,
      preference: preference?.route ?? null,
      choices,
      revision: processingRevision(snapshot, stamp)
    }
    const running = active.get(bound.owner)
    if (!reviewing && running && running.caller === bound.caller && !running.stop.signal.aborted) {
      return { ...state, status: 'running', requestId: running.requestId, runId: running.runId }
    }
    if (!preference) {
      return snapshot.automatic
        ? { ...state, status: 'unavailable', reason: capability.reason ?? 'model' }
        : { ...state, status: 'disabled', reason: capability.reason }
    }
    const reason =
      capability.reason ??
      (preference.configuration !== snapshot.configuration
        ? 'host'
        : !hasChoice(choices, preference.route)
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
    input: WorldProcessingPreference | 'auto',
    expected: string
  ) {
    const parsed = input === 'auto' ? null : route.nullable().parse(input)
    const preference = parsed ? stripRouteCatalog(parsed) : null
    const bound = bind(context)
    const { owner } = bound
    requireThat(!changing.has(owner), 'conflict')
    changing.add(owner)
    try {
      const previous = await bound.access()
      const capability = await resolve(context)
      const { stamp, choices } = selection(previous, capability)
      requireThat(expected === processingRevision(previous, stamp), 'stale')
      requireThat(
        !preference || (!capability.reason && hasChoice(choices, preference)),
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
        preference:
          input === 'auto'
            ? 'auto'
            : preference
              ? {
                  route: preference,
                  stamp: capability.stamp,
                  configuration: previous.configuration
                }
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
    const request = runRequest.parse(input)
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
      const { revision } = snapshot
      const { preference, stamp } = selection(snapshot, capability)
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
            selection(latest, now).stamp === stamp &&
            !now.reason &&
            hasChoice(now.choices, preference?.route ?? null),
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
          hasChoice(capability.choices, preference.route),
        'unavailable'
      )
      const digest = processingDigest(context.identity, request, preference.route, runId)
      await bound.access({
        op: 'reserve',
        requestId,
        runId,
        digest,
        revision,
        ...(snapshot.automatic ? { automatic: preference } : {})
      })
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
        if (!triple || !mentionsEndpoints(selected, triple)) {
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
