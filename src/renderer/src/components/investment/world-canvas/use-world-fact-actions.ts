import { useCallback, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { Translate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import type { WorldHit } from '../../../../../shared/loupist/world-query'
import type { WorldFact, WorldRevision } from '../../../../../shared/world-editor'

export type LastDeletedWorldFact = {
  revisionId: string
  summary: string
  restore: {
    view: 'world' | 'lens'
    payload: WorldFact
  } | null
}

function hasStringProp<K extends string>(obj: object, key: K): obj is object & Record<K, string> {
  return key in obj && typeof Reflect.get(obj, key) === 'string'
}

function hasNumberProp<K extends string>(obj: object, key: K): obj is object & Record<K, number> {
  return key in obj && typeof Reflect.get(obj, key) === 'number'
}

function isWorldRevisionRecord(value: unknown): value is WorldRevision {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  return (
    hasStringProp(value, 'title') &&
    hasStringProp(value, 'source') &&
    hasStringProp(value, 'from') &&
    hasStringProp(value, 'relation') &&
    hasStringProp(value, 'to') &&
    hasNumberProp(value, 'start') &&
    hasNumberProp(value, 'end')
  )
}

function toRestoreSpec(rev: WorldRevision): LastDeletedWorldFact['restore'] {
  return {
    view: rev.lens ? 'lens' : 'world',
    payload: {
      title: rev.title,
      source: rev.source,
      start: rev.start,
      end: rev.end,
      from: rev.from,
      relation: rev.relation,
      to: rev.to,
      ...(rev.lens ? { lens: rev.lens } : {})
    }
  }
}

export function useWorldFactActions({
  workspace,
  host,
  onRefresh,
  t
}: {
  workspace: string
  host: string
  onRefresh: () => void
  t: Translate
}) {
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [restoring, setRestoring] = useState(false)
  const [lastDeleted, setLastDeleted] = useState<LastDeletedWorldFact | null>(null)
  const restoringRef = useRef(false)
  const restoredIdsRef = useRef<Set<string>>(new Set())

  const undoLastDelete = useCallback(
    async (target?: LastDeletedWorldFact) => {
      const api = window.api?.loupist
      const item = target ?? lastDeleted
      if (
        !item?.restore ||
        host !== 'local' ||
        !api ||
        restoringRef.current ||
        restoredIdsRef.current.has(item.revisionId)
      ) {
        return
      }
      restoringRef.current = true
      restoredIdsRef.current.add(item.revisionId)
      setRestoring(true)
      try {
        await api.knowledge({
          selector: `id:${workspace}`,
          action: item.restore.view,
          verb: 'propose',
          input: JSON.stringify({ ...item.restore.payload, previousRevisionId: item.revisionId }),
          requestId: createNonSecureContextUuid()
        })
        setLastDeleted((current) => (current?.revisionId === item.revisionId ? null : current))
        onRefresh()
        toast.success(t('investment.worldCanvas.factRestored', 'Fact restored to World.'))
      } catch {
        restoredIdsRef.current.delete(item.revisionId)
        toast.error(
          t('investment.worldCanvas.factRestoreFailed', 'Could not restore fact to World.')
        )
      }
      restoringRef.current = false
      setRestoring(false)
    },
    [host, lastDeleted, onRefresh, t, workspace]
  )

  const deleteFact = useCallback(
    async (hit: WorldHit) => {
      const api = window.api?.loupist
      if (host !== 'local' || !api || deletingId) {
        return
      }
      const selector = `id:${workspace}`
      setDeletingId(hit.revisionId)
      try {
        let restore: LastDeletedWorldFact['restore'] = null
        if (!hit.observation) {
          try {
            const shown = await api.knowledge({
              selector,
              action: 'world',
              verb: 'show',
              ref: hit.revisionId,
              requestId: createNonSecureContextUuid()
            })
            if (isWorldRevisionRecord(shown)) {
              restore = toRestoreSpec(shown)
            }
          } catch {
            restore = null
          }
        }
        await api.knowledge({
          selector,
          action: 'world',
          verb: 'withdraw',
          ref: hit.revisionId,
          requestId: createNonSecureContextUuid()
        })
        const summary =
          hit.from && hit.relation && hit.to
            ? `${hit.from} · ${hit.relation} · ${hit.to}`
            : hit.title
        const saved: LastDeletedWorldFact = {
          revisionId: hit.revisionId,
          summary,
          restore
        }
        setLastDeleted(saved)
        onRefresh()
        toast.success(
          t('investment.worldCanvas.factDeleted', 'Removed fact from World.'),
          restore
            ? {
                action: {
                  label: t('common.undo', 'Undo'),
                  onClick: () => void undoLastDelete(saved)
                }
              }
            : undefined
        )
      } catch {
        toast.error(
          t('investment.worldCanvas.factDeleteFailed', 'Could not remove fact from World.')
        )
      }
      setDeletingId((current) => (current === hit.revisionId ? null : current))
    },
    [deletingId, host, onRefresh, t, undoLastDelete, workspace]
  )

  return {
    deleteFact,
    undoLastDelete,
    dismissUndo: () => setLastDeleted(null),
    deletingId,
    restoring,
    lastDeleted
  }
}
