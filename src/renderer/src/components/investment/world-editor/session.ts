import { subscribeToBotChanges } from '@/lib/bot-catalog-snapshot'
import { subscribeToBotGroupChanges } from '@/lib/bot-group-catalog-snapshot'
import { useAppStore } from '@/store'
import { useCallback, useState } from 'react'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import type {
  WorldEdit,
  WorldEditorResult,
  WorldFact,
  WorldRevision
} from '../../../../../shared/world-editor'
import type { InvestmentModel } from '../investment-context'
import { graphRoute } from '../knowledge-graph/graph-session'

export function startEditor(
  model: InvestmentModel,
  paneTabId: string,
  sessionId: string,
  expired: (revoked: boolean) => void,
  view: 'world' | 'lens' = 'world'
) {
  const lifetime = new AbortController()
  const { signal } = lifetime
  const route = graphRoute(model, paneTabId, view, sessionId, signal)
  const api = window.api?.worldEditor
  if (!route || !api || !window.api?.onWorldEditorInvalidated) {
    return null
  }
  const send: typeof api = (request) => api(view === 'lens' ? { ...request, view } : request)
  const { target, current } = route
  const stops: (() => void)[] = []
  let busy = false

  function close() {
    if (signal.aborted) {
      return
    }
    lifetime.abort()
    for (const stop of stops) {
      stop()
    }
    void send({ op: 'close', target }).catch(() => {})
  }
  function invalidate(revoked: boolean) {
    if (!signal.aborted) {
      close()
      expired(revoked)
    }
  }
  function verify() {
    if (!current()) {
      const auth = useAppStore.getState().orcaProfileAuthStatus
      invalidate(
        !!auth?.credentialError ||
          !!auth?.managedGate?.blocked ||
          auth?.state === 'reconnect-required' ||
          !model.canUseSession(sessionId)
      )
    }
    return !signal.aborted
  }
  async function request(edit?: WorldEdit): Promise<WorldEditorResult | null> {
    if (busy || !verify()) {
      return null
    }
    busy = true
    try {
      const result = await send(edit ? { ...edit, target } : { op: 'open', target })
      if (!verify()) {
        return null
      }
      if (result?.ok === false || (result?.ok === true && Array.isArray(result.revisions))) {
        return result
      }
    } catch {
      if (!verify()) {
        return null
      }
    } finally {
      busy = false
    }
    return { ok: false, reason: 'unavailable' }
  }
  try {
    stops.push(useAppStore.subscribe(verify))
    stops.push(subscribeToBotChanges(verify))
    stops.push(subscribeToBotGroupChanges(verify))
    document.addEventListener('visibilitychange', verify, { signal })
    window.addEventListener('pagehide', () => invalidate(true), { signal })
  } catch {
    close()
    return null
  }
  return { target, request, close, signal, verify }
}

export type EditorSession = NonNullable<ReturnType<typeof startEditor>>

type DraftBuffer = {
  draft?: { fact: WorldFact; previousRevisionId?: string }
  retry?: WorldEdit
}

export function useDraftBuffer(key: string) {
  const [buffers, setBuffers] = useState(() => new Map<string, DraftBuffer>())
  function setBuffer(value?: DraftBuffer) {
    setBuffers((old) => {
      const next = new Map(old)
      if (value) {
        next.set(key, value)
      } else {
        next.delete(key)
      }
      return next
    })
  }
  const clear = useCallback(() => setBuffers(new Map()), [])
  return { work: buffers.get(key), setBuffer, clear }
}

export function reviewedEdit(
  work: DraftBuffer | undefined,
  include: boolean,
  remove?: WorldRevision
): WorldEdit | undefined {
  const { draft, retry } = work ?? {}
  if (remove?.available) {
    if (retry?.op === 'remove' && retry.revisionId === remove.revisionId) {
      return retry
    }
    return { op: 'remove', requestId: createNonSecureContextUuid(), revisionId: remove.revisionId }
  }
  if (!draft || remove) {
    return
  }
  if (retry?.op === 'save') {
    return retry.available === include ? retry : undefined
  }
  return {
    ...draft.fact,
    ...(draft.previousRevisionId ? { previousRevisionId: draft.previousRevisionId } : {}),
    op: 'save',
    requestId: createNonSecureContextUuid(),
    reviewed: true,
    available: include
  }
}

export function confirmed(edit: WorldEdit, result: Extract<WorldEditorResult, { ok: true }>) {
  const { receipt, revisions } = result
  if (receipt?.requestId !== edit.requestId) {
    return
  }
  const row = revisions.find((item) => item.revisionId === receipt.revisionId)
  if (!row) {
    return
  }
  if (edit.op === 'remove') {
    return row.revisionId === edit.revisionId && row.available === false ? row : undefined
  }
  if (
    // A later revision may already have replaced an included save when its receipt is retried.
    typeof row.available === 'boolean' &&
    (edit.available || !row.available) &&
    row.previousRevisionId === edit.previousRevisionId &&
    row.title === edit.title &&
    row.source === edit.source &&
    row.start === edit.start &&
    row.end === edit.end &&
    row.from === edit.from &&
    row.relation === edit.relation &&
    row.to === edit.to &&
    row.lens?.measurement === edit.lens?.measurement &&
    row.lens?.unit === edit.lens?.unit &&
    row.lens?.support === edit.lens?.support &&
    row.lens?.counter === edit.lens?.counter &&
    row.lens?.when === edit.lens?.when &&
    JSON.stringify(row.lens?.requires) === JSON.stringify(edit.lens?.requires)
  ) {
    return row
  }
  return undefined
}
