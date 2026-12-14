import { disclose, discloseProjection, discloseWorldPage } from './disclosure'
import { readDesktopModelsOrStatus, resolveProcessingChoice } from './builtin-processing'
import { worldSummary } from './world-summary'
import { randomUUID } from 'node:crypto'
import type { BrowserWindow } from 'electron'
import type { KnowledgeRequest } from '../../../shared/rpc-contract/loupist-params'
import { requireThat } from '../../aie/contract'
import { evaluateLens } from '../../aie/lens/lens'
import { authorized, editWorld, inspectWorld } from '../../aie/world/publisher'
import { editSchema } from '../../aie/world/validation'
import { confirmExtraction } from '../../aie/world/consent'
import {
  parseProposal,
  checkCompletion,
  sourceRevision,
  type Trace
} from '../../aie/world/proposal'
import { source } from '../../aie/world/fields'
import type { desktopReader } from '../workspace-access'
import type { StorageClient } from '../storage/client'

type Engine = Extract<KnowledgeRequest, { action: 'world' | 'lens' }>
type Draft = {
  desktop?: boolean
  id: string
  request: Engine
  head: string
  expires: number
  trace?: Trace
}
export function builtin(
  storage: StorageClient,
  scope: string,
  current: () => boolean,
  signal: AbortSignal,
  notify: () => void
) {
  const record = { family: 'research' as const, scope }
  const load = async () => {
    const { body, version } = await storage.read(record, current)
    const drafts: Draft[] = body ? JSON.parse(body.toString()) : []
    return { version, drafts: drafts.filter((d) => d.expires > Date.now()) }
  }
  const save = async (version: number, drafts: Draft[]) => {
    requireThat(drafts.length <= 16, 'too_many_pending')
    await storage.write(record, version, Buffer.from(JSON.stringify(drafts)), current, { signal })
    notify()
  }
  const pending = async () =>
    (await load()).drafts.map(({ id, request: r }) => ({
      id,
      view: r.action,
      fact:
        r.action === 'world' && r.verb === 'propose' && r.input
          ? worldSummary(r.input, id)
          : undefined,
      summary: [r.action, r.verb, r.agent, r.model, r.ref, r.input].filter(Boolean).join(' ')
    }))
  async function run(
    reader: ReturnType<typeof desktopReader>,
    request: Engine,
    window?: BrowserWindow,
    desktop = false
  ) {
    const worldOnly = ['configure', 'extract', 'models', 'status', 'cancel']
    requireThat(
      request.action === 'world' ? request.verb !== 'evaluate' : !worldOnly.includes(request.verb),
      'invalid_request'
    )
    const { verb: operation } = request
    if (
      operation === 'graph' ||
      operation === 'search' ||
      operation === 'paths' ||
      operation === 'compare'
    ) {
      const { query, from, to, asOf, validAt, communityId, hops, limit, cursor, generation } =
        request
      const mode = operation === 'graph' ? (request.mode ?? 'neighborhood') : operation
      requireThat(
        request.action === 'world' &&
          (mode !== 'search' || query) &&
          (mode !== 'ppr' || query || from) &&
          (!['paths', 'compare'].includes(mode) || (from && to)),
        'invalid_request'
      )
      const pageOptions = { asOf, validAt, communityId, hops, limit, cursor, generation }
      const options = { mode, query, from, to, ...pageOptions } as const
      return reader('world', async (context) => {
        const retrieval = { desktop, request: options }
        const { page } = await authorized(
          context,
          { scope: context.scope, purpose: 'graph', retrieval },
          context.signal
        )
        context.check()
        requireThat(page, 'unavailable')
        return discloseWorldPage(page, desktop)
      })
    }
    const { drafts, version } = await load()
    const draft = drafts.find((d) => d.id === request.ref)
    if (request.verb === 'discard') {
      requireThat(draft && draft.request.action === request.action, 'unknown_proposal')
      await save(
        version,
        drafts.filter((d) => d !== draft)
      )
      return { status: 'discarded' }
    }
    const approve = request.verb === 'apply'
    if (approve) {
      requireThat(draft && draft.request.action === request.action, 'unknown_proposal')
      if (!window) {
        return { status: 'approval_required', proposalId: draft.id }
      }
    }
    if (desktop && (operation === 'models' || operation === 'status')) {
      return readDesktopModelsOrStatus(reader, current, signal)
    }
    const req = approve && draft ? draft.request : request
    const { verb, action: view } = req
    return reader(view, async (context): Promise<unknown> => {
      const { check, scope, signal: live } = context
      if (verb === 'evaluate') {
        const { publication, verified, origins } = await authorized(
          context,
          { scope, purpose: 'graph' },
          live
        )
        check()
        const input = publication?.lens?.input
        const cut = input && evaluateLens({ signal: live, current: () => input }, input.head)
        return discloseProjection(
          { revision: verified?.sequence, findings: cut ? [...cut.findings] : [] },
          origins,
          desktop,
          verified?.sequence
        )
      }
      const { worldProcessor } = await import('../../aie/processing/desktop')
      check()
      if (verb === 'models' || verb === 'status') {
        const state = await worldProcessor.state(context)
        check()
        return desktop
          ? state
          : { revision: state.revision, ...(verb === 'models' ? { choices: state.choices } : {}) }
      }
      if (verb === 'cancel') {
        requireThat(req.ref, 'invalid_request')
        return worldProcessor.cancel(context, req.ref)
      }
      if (desktop && verb === 'configure' && !approve) {
        const state = await worldProcessor.state(context)
        const choice = resolveProcessingChoice(state.choices, req.agent, req.model)
        return worldProcessor.configure(context, choice, state.revision)
      }
      const { revisions, reviewHead, origins } = await authorized(
        context,
        { scope, purpose: 'editor' },
        live
      )
      check()
      const visible = revisions
        .filter((row) => row.available)
        .map((row) => disclose(row, origins?.[row.revisionId], desktop))
      if (verb === 'history') {
        return visible
      }
      if (verb === 'list') {
        return visible.filter((row) => row.current)
      }
      if (verb === 'show') {
        return visible.find((row) => row.revisionId === req.ref) ?? null
      }
      requireThat(
        reviewHead &&
          (!approve || draft?.head === reviewHead) &&
          (req.expectedRevision === undefined || req.expectedRevision === revisions.length),
        'stale'
      )
      const id = approve && draft ? draft.id : randomUUID()
      const item: Draft = {
        desktop: approve ? draft?.desktop : desktop,
        id,
        request: req,
        head: reviewHead,
        expires: Date.now() + 900000
      }
      const other = drafts.filter((d) => d.id !== id)
      const stage = async (value: Draft) => {
        await save(version, [...other, value])
        return { status: 'approval_required', proposalId: id, requestId: req.requestId }
      }
      if (!approve) {
        const existing = drafts.find((d) => d.request.requestId === req.requestId)
        if (existing) {
          requireThat(JSON.stringify(existing.request) === JSON.stringify(req), 'conflict')
          return { status: 'approval_required', proposalId: existing.id }
        }
      }
      if (verb === 'configure' || verb === 'extract') {
        const state = await worldProcessor.state(context)
        if (verb === 'configure') {
          const choice = resolveProcessingChoice(state.choices, req.agent, req.model)
          if (!approve) {
            return stage(item)
          }
          const result = await worldProcessor.configure(context, choice, state.revision)
          await save(version, other)
          return result
        }
        const text = source.parse(req.input)
        const route = state.preference
        requireThat(route, 'choose_model')
        if (!approve || !window) {
          return stage(item)
        }
        const input = {
          source: text,
          start: 0,
          end: text.length,
          revision: state.revision,
          requestId: id
        }
        requireThat(await confirmExtraction(window, context, route, input, live), 'cancelled')
        const result = await worldProcessor.run(
          context,
          input,
          (text) => parseProposal(text),
          async () => requireThat((await inspectWorld(context)) === reviewHead, 'stale')
        )
        if (!result.draft || !result.state.runId) {
          await save(version, other)
          return result.state
        }
        const fact = {
          source: text,
          start: 0,
          end: text.length,
          title: 'Reviewed passage',
          ...result.draft
        }
        const trace: Trace = {
          proposalId: id,
          requestId: id,
          runId: result.state.runId,
          revision: input.revision,
          route,
          labels: result.draft,
          head: reviewHead,
          sourceRevision: sourceRevision(fact)
        }
        return stage({
          ...item,
          request: { ...req, verb: 'propose', input: JSON.stringify(fact) },
          trace
        })
      }
      const body =
        verb === 'withdraw'
          ? { op: 'remove', requestId: id, revisionId: req.ref }
          : JSON.parse(req.input ?? 'null')
      if (verb !== 'withdraw') {
        requireThat(
          body &&
            typeof body === 'object' &&
            !('reviewed' in body) &&
            !('op' in body) &&
            !('requestId' in body),
          'invalid_proposal'
        )
      }
      const edit = editSchema.parse(
        verb === 'withdraw'
          ? body
          : { ...body, op: 'save', requestId: id, reviewed: true, available: true }
      )
      requireThat(edit.op === 'remove' || (view === 'lens') === !!edit.lens, 'invalid_proposal')
      if (!approve || !window) {
        return stage(item)
      }
      const trace = draft?.trace
      const result = await editWorld(
        context,
        window,
        revisions,
        edit,
        trace ? { proposalId: id, trace } : undefined,
        async (ctx, t) => checkCompletion(await worldProcessor.state(ctx), t),
        draft?.desktop !== true || trace?.route.isolation === 'read-only-sandbox'
      )
      requireThat(result, 'cancelled')
      await save(version, other)
      return result.receipt
    })
  }
  return { pending, run }
}
