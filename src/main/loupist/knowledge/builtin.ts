import { disclose, discloseProjection, discloseWorldPage } from './disclosure'
import {
  pendingDrafts,
  type Draft,
  readDesktopModelsOrStatus,
  resolveProcessingChoice
} from './builtin-processing'
import { randomUUID } from 'node:crypto'
import type { BrowserWindow } from 'electron'
import { requireThat } from '../contract'
import { journalRequestId } from '../world/structured'
import { evaluateLens } from '../lens/lens'
import { authorized, editWorld, inspectWorld } from '../world/publisher'
import { validRelationship } from '../world/relationship'
import { editSchema } from '../world/validation'
import { confirmExtraction } from '../world/consent'
import { parseProposal, checkCompletion, sourceRevision } from '../world/proposal'
import { source } from '../world/fields'
import type { desktopReader } from '../workspace-access'
import type { StorageClient } from '../storage/client'

type Engine = Draft['request']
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
    requireThat(current() && !signal.aborted, 'denied')
    const drafts: Draft[] = body ? JSON.parse(body.toString()) : []
    return { version, drafts: drafts.filter((d) => d.expires > Date.now()) }
  }
  const save = async (version: number, drafts: Draft[]) => {
    requireThat(drafts.length <= 16, 'too_many_pending')
    await storage.write(record, version, Buffer.from(JSON.stringify(drafts)), current, { signal })
    notify()
  }
  const pending = async (reader?: ReturnType<typeof desktopReader>) => {
    const { drafts } = await load()
    const result = await pendingDrafts(drafts, reader)
    requireThat(current() && !signal.aborted, 'denied')
    return result
  }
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
    const draft =
      operation === 'apply' || operation === 'discard'
        ? drafts.find((d) => d.id === request.ref)
        : undefined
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
    if (operation === 'models' || operation === 'status') {
      const state = await readDesktopModelsOrStatus(reader)
      return desktop
        ? state
        : {
            world: state.world,
            revision: state.revision,
            ...(operation === 'models' ? { choices: state.choices } : {})
          }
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
      const { revisions, reviewHead, origins } = await authorized(
        context,
        { scope, purpose: 'editor' },
        live
      )
      check()
      if (verb === 'history' || verb === 'list' || verb === 'show') {
        const visible = revisions
          .filter((row) => row.available || (desktop && verb === 'history'))
          .filter((row) =>
            verb === 'show' ? row.revisionId === req.ref : verb === 'history' || row.current
          )
          .map((row) => disclose(row, origins?.[row.revisionId], desktop))
        return verb === 'show' ? (visible[0] ?? null) : visible
      }
      requireThat(
        reviewHead &&
          (!approve || draft?.head === reviewHead) &&
          (req.expectedRevision === undefined || req.expectedRevision === revisions.length),
        'stale'
      )
      const id =
        draft?.id ??
        (verb === 'propose' || verb === 'withdraw'
          ? journalRequestId(scope.workspace, desktop, req.requestId)
          : randomUUID())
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
      let trace = draft?.trace
      let body: unknown
      if (verb === 'configure' || verb === 'extract' || verb === 'cancel') {
        const { worldProcessor } = await import('../processing/desktop')
        check()
        if (verb === 'cancel') {
          requireThat(req.ref, 'invalid_request')
          return worldProcessor.cancel(context, req.ref)
        }
        const state = await worldProcessor.state(context)
        if (verb === 'configure') {
          const choice = resolveProcessingChoice(state.choices, req.agent, req.model, req.effort)
          if (!approve && !desktop) {
            return stage(item)
          }
          const result = await worldProcessor.configure(context, choice, state.revision)
          if (approve) {
            await save(version, other)
          }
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
          title: 'Extracted passage',
          ...result.draft
        }
        trace = {
          proposalId: id,
          requestId: id,
          runId: result.state.runId,
          revision: input.revision,
          route,
          labels: result.draft,
          head: reviewHead,
          sourceRevision: sourceRevision(fact)
        }
        body = fact
      } else if (verb === 'withdraw') {
        body = { op: 'remove', requestId: id, revisionId: req.ref }
      } else {
        requireThat(verb === 'propose', 'invalid_request')
        body = JSON.parse(req.input ?? 'null')
      }
      requireThat(body && typeof body === 'object', 'invalid_proposal')
      if (verb !== 'withdraw') {
        requireThat(
          !('reviewed' in body) && !('op' in body) && !('requestId' in body),
          'invalid_proposal'
        )
      }
      const edit = editSchema.parse(
        verb === 'withdraw'
          ? body
          : { ...body, op: 'save', requestId: id, reviewed: true, available: true }
      )
      requireThat(edit.op === 'remove' || (view === 'lens') === !!edit.lens, 'invalid_proposal')
      const agent = !item.desktop || !!trace
      if (edit.op === 'save' && agent) {
        requireThat(validRelationship(edit), 'invalid_relationship')
      }
      const receipt = await editWorld(
        context,
        edit,
        agent,
        trace ? { proposalId: id, trace } : undefined,
        async (ctx, t) => {
          const { worldProcessor } = await import('../processing/desktop')
          checkCompletion(await worldProcessor.state(ctx, t.runId), t)
          requireThat(draft && draft.expires > Date.now(), 'stale')
        }
      )
      if (approve) {
        await save(version, other)
      }
      return { status: 'committed', requestId: req.requestId, revisionId: receipt.revisionId }
    })
  }
  return { pending, run }
}
