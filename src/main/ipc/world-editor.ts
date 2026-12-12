import { isDeepStrictEqual as same } from 'node:util'
import type { WorldProcessingIPCResult } from '../../shared/world-processing-ipc'
import type { BrowserWindow } from 'electron'
import type { PortfolioTarget } from '../../shared/portfolio/desktop'
import type { WorldEdit, WorldEditorResult, WorldRevision } from '../../shared/world-editor'
import { requireThat } from '../aie/contract'
import { withWorldContext, type WorldContext } from '../aie/desktop-knowledge-graph'
import { desktopKnowledgeSignal } from '../aie/desktop-knowledge-lifetime'
import type { createDesktopPortfolio } from '../aie/portfolio/desktop-portfolio'
import { paperCommand } from '../aie/portfolio/paper-book'
import { watchAccess } from '../aie/view-settings/access-deadline'
import { configurationLifetime, editWorld } from '../aie/world/publisher'
import { connectExtraction } from '../aie/world/extraction'
import { review } from '../aie/world/proposal'
import { editSchema } from '../aie/world/validation'

type Bind = ReturnType<typeof createDesktopPortfolio>['bindOwner']

export function connectWorldEditor(
  bind: Bind,
  trusted: () => boolean,
  window: BrowserWindow,
  invalidate: (paneTabId: string) => void
) {
  let active: ReturnType<typeof start> | undefined

  function start(target: PortfolioTarget, view: 'world' | 'lens') {
    const controller = new AbortController()
    const signal = AbortSignal.any([
      desktopKnowledgeSignal,
      configurationLifetime(),
      controller.signal
    ])
    let route: ReturnType<Bind> = null
    let renew: (() => void) | undefined
    let owner: WorldContext | undefined
    let revisions: WorldRevision[] = []
    let busy = false
    let head: string | undefined
    const extraction: ReturnType<typeof connectExtraction> | undefined =
      view === 'world'
        ? connectExtraction(window, access, () =>
            head && !busy && current() ? { head, revisions } : undefined
          )
        : undefined
    function close(notify = false) {
      if (controller.signal.aborted) {
        return
      }
      const present = active?.close === close
      if (present) {
        active = undefined
      }
      controller.abort()
      extraction?.clear()
      head = undefined
      route?.close()
      revisions = []
      if (present && notify && trusted()) {
        invalidate(target.paneTabId)
      }
    }
    const revoke = () => close(true)
    const current = (): boolean =>
      !signal.aborted &&
      active?.close === close &&
      trusted() &&
      !window.isDestroyed() &&
      route?.current() === true
    const lease = { target, view, signal, current }

    async function access<T>(run: (context: WorldContext) => Promise<T>) {
      const initial = owner
      requireThat(initial && current(), 'denied')
      initial.check()
      renew?.()
      const result = await withWorldContext(lease, async (context) => {
        requireThat(
          same(context.identity, initial.identity) &&
            context.profileId === initial.profileId &&
            same(context.scope, initial.scope),
          'denied'
        )
        return run(context)
      })
      initial.check()
      renew?.()
      return result
    }

    async function request(edit?: WorldEdit, proposalId?: string): Promise<WorldEditorResult> {
      if (edit && extraction?.busy()) {
        return { ok: false, reason: 'cancelled' }
      }
      if (busy || (edit && !owner)) {
        return { ok: false, reason: 'unavailable' }
      }
      busy = true
      try {
        if (!owner) {
          signal.throwIfAborted()
          signal.addEventListener('abort', revoke, { once: true })
          route = bind(target, trusted, revoke)
          requireThat(current(), 'denied')
          const ready = Promise.withResolvers<WorldContext>()
          // Keep host, epoch, account and admission listeners for the displayed private history.
          void withWorldContext(lease, async (context) => {
            context.check()
            ready.resolve(context)
            await new Promise<void>((resolve) =>
              context.signal.addEventListener('abort', () => resolve(), { once: true })
            )
          }).catch((error: unknown) => {
            ready.reject(error)
            revoke()
          })
          const context = await ready.promise
          context.check()
          owner = context
          context.signal.addEventListener('abort', revoke, { once: true })
          renew = watchAccess(
            context.signal,
            () => {
              context.check()
              return current()
            },
            revoke
          )
        }
        const review = edit ? extraction?.review(edit, proposalId) : undefined
        const result = await access((context) =>
          editWorld(context, window, revisions, edit, review, extraction?.recheck)
        )
        if (!result) {
          return { ok: false, reason: 'cancelled' }
        }
        revisions = result.revisions
        head = result.reviewHead
        extraction?.clear()
        return { ok: true, revisions, ...(result.receipt ? { receipt: result.receipt } : {}) }
      } catch {
        close(true)
        return { ok: false, reason: 'unavailable' }
      } finally {
        busy = false
      }
    }
    return { target, view, request, close, extraction }
  }

  return {
    close: () => active?.close(),
    async process(value: unknown): Promise<WorldProcessingIPCResult> {
      if (!trusted() || !value || typeof value !== 'object' || !('target' in value)) {
        return { ok: false, reason: 'invalid' }
      }
      const { target, ...body } = value
      const parsed = paperCommand.safeParse({ action: 'open', target })
      if (!parsed.success || parsed.data.action !== 'open') {
        return { ok: false, reason: 'invalid' }
      }
      if (!active?.extraction || !same(active.target, parsed.data.target)) {
        return { ok: false, reason: 'unavailable' }
      }
      return active.extraction.process(body)
    },
    async request(value: unknown): Promise<WorldEditorResult> {
      if (
        !trusted() ||
        !value ||
        typeof value !== 'object' ||
        !('target' in value) ||
        !('op' in value)
      ) {
        return { ok: false, reason: 'invalid' }
      }
      const envelope: typeof value & { view?: unknown } = value
      const { target: raw, view = 'world', ...body } = envelope
      if (view !== 'lens' && view !== 'world') {
        return { ok: false, reason: 'invalid' }
      }
      const parsed = paperCommand.safeParse({ action: 'open', target: raw })
      if (!parsed.success || parsed.data.action !== 'open') {
        return { ok: false, reason: 'invalid' }
      }
      const { target } = parsed.data
      if (body.op === 'open' && Object.keys(body).length === 1) {
        active?.close(active.view !== view || !same(active.target, target))
        active = start(target, view)
        return active.request()
      }
      if (!active || active.view !== view || !same(active.target, target)) {
        return { ok: false, reason: 'unavailable' }
      }
      if (body.op === 'close' && Object.keys(body).length === 1) {
        active.close()
        return { ok: true, revisions: [] }
      }
      if ('proposalId' in body) {
        const { proposalId, ...input } = body
        const proposal = review.shape.proposalId.safeParse(proposalId)
        const save = editSchema.safeParse(input)
        if (
          view !== 'world' ||
          !proposal.success ||
          !save.success ||
          save.data.op !== 'save' ||
          save.data.lens
        ) {
          return { ok: false, reason: 'invalid' }
        }
        return active.request(save.data, proposal.data)
      }
      const edit = editSchema.safeParse(body)
      if (!edit.success || (edit.data.op === 'save' && (view === 'lens') !== !!edit.data.lens)) {
        return { ok: false, reason: 'invalid' }
      }
      return active.request(edit.data)
    }
  }
}
