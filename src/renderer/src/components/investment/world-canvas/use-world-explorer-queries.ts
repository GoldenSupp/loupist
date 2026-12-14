import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Translate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import type { WorldHit, WorldPage, WorldQuery } from '../../../../../shared/loupist/world-query'
import {
  buildWorldQueryRequest,
  computeAsOfIso,
  filterWorldPage,
  type WorldExplorerState
} from './world-explorer-state'

function mergeWorldPages(base: WorldPage, next: WorldPage): WorldPage {
  const seenNodes = new Set(base.nodes.map((node) => node.id))
  const seenEdges = new Set(base.edges.map((edge) => edge.id))
  const seenHits = new Set(base.hits.map((hit) => hit.revisionId))
  const nodes = [...base.nodes, ...next.nodes.filter((n) => !seenNodes.has(n.id))].slice(0, 150)
  const edges = [...base.edges, ...next.edges.filter((e) => !seenEdges.has(e.id))].slice(
    0,
    Math.max(0, 350 - nodes.length)
  )
  const hits = [...base.hits, ...next.hits.filter((h) => !seenHits.has(h.revisionId))].slice(0, 150)
  return { ...next, nodes, edges, hits }
}

export function useWorldExplorerQueries(args: {
  workspace: string
  host: string
  state: WorldExplorerState
  t: Translate
}) {
  const { workspace, host, state, t } = args
  const api = host === 'local' ? window.api?.loupist : undefined
  const selector = `id:${workspace}`

  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [page, setPage] = useState<WorldPage | null>(null)
  const [initialLoading, setInitialLoading] = useState(() => Boolean(api))
  const [showPendingIndicator, setShowPendingIndicator] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)
  const [detailResult, setDetailResult] = useState<{
    selectionKey: string
    hits: WorldHit[]
  }>({ selectionKey: '', hits: [] })

  const requestSeqRef = useRef(0)
  const detailSeqRef = useRef(0)

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(state.searchText), 180)
    return () => clearTimeout(timer)
  }, [state.searchText])

  const effectiveState = useMemo(
    () => ({ ...state, searchText: debouncedSearch }),
    [debouncedSearch, state]
  )
  const queryRequest: WorldQuery = useMemo(
    () => buildWorldQueryRequest(effectiveState),
    [effectiveState]
  )

  useEffect(() => {
    if (!api) {
      return
    }
    const seq = ++requestSeqRef.current
    const pendingTimer = setTimeout(() => {
      if (requestSeqRef.current === seq) {
        setShowPendingIndicator(true)
      }
    }, 200)
    void api
      .worldQuery({ ...queryRequest, selector, requestId: createNonSecureContextUuid() })
      .then((result) => {
        if (requestSeqRef.current !== seq) {
          return
        }
        setPage(result)
        setErrorMessage(null)
        setInitialLoading(false)
        setShowPendingIndicator(false)
      })
      .catch(() => {
        if (requestSeqRef.current !== seq) {
          return
        }
        setErrorMessage(
          t('investment.worldCanvas.queryFailed', 'Could not load matching World records.')
        )
        setInitialLoading(false)
        setShowPendingIndicator(false)
      })
    return () => clearTimeout(pendingTimer)
  }, [api, queryRequest, refreshTick, selector, t])

  useEffect(() => {
    if (!api) {
      return
    }
    return api.subscribe((notice) => {
      if (notice.workspace === workspace && notice.domain === 'knowledge') {
        setRefreshTick((n) => n + 1)
      }
    })
  }, [api, workspace])

  const displayPage = useMemo(
    () => (page ? filterWorldPage(page, state.contestedOnly) : null),
    [page, state.contestedOnly]
  )

  const selectedSelectionKey = state.selection
    ? `${state.selection.kind}:${state.selection.id}:${page?.generation ?? 0}:${state.timeSlice}:${state.customAsOfDate}`
    : ''

  const detailNodeTarget = useMemo(() => {
    if (!api || !displayPage || state.selection?.kind !== 'node') {
      return null
    }
    const node = displayPage.nodes.find((item) => item.id === state.selection?.id)
    if (!node) {
      return null
    }
    const existingHits = displayPage.hits.filter((hit) =>
      node.kind === 'entity'
        ? hit.fromId === node.id || hit.toId === node.id
        : node.citations.some((c) => c.revisionId === hit.revisionId)
    )
    if (node.kind === 'entity' && existingHits.length >= node.evidenceCount) {
      return null
    }
    if (node.kind === 'supernode' && existingHits.length >= Math.min(3, node.evidenceCount)) {
      return null
    }
    return node
  }, [api, displayPage, state.selection])

  useEffect(() => {
    if (!api || !detailNodeTarget) {
      return
    }
    let active = true
    const seq = ++detailSeqRef.current
    const key = selectedSelectionKey
    const asOf = computeAsOfIso(state.timeSlice, state.customAsOfDate)
    const detailQuery =
      detailNodeTarget.kind === 'supernode'
        ? {
            mode: 'neighborhood' as const,
            communityId: detailNodeTarget.communityId,
            limit: 40,
            ...(asOf ? { asOf } : {})
          }
        : {
            mode: 'neighborhood' as const,
            from: detailNodeTarget.id,
            hops: 1,
            limit: 150,
            ...(asOf ? { asOf } : {})
          }
    void api
      .worldQuery({ ...detailQuery, selector, requestId: createNonSecureContextUuid() })
      .then((res) => {
        if (!active || detailSeqRef.current !== seq) {
          return
        }
        setDetailResult({ selectionKey: key, hits: res.hits })
      })
      .catch(() => {
        if (!active || detailSeqRef.current !== seq) {
          return
        }
        setDetailResult({ selectionKey: key, hits: [] })
      })
    return () => {
      active = false
    }
  }, [api, detailNodeTarget, selectedSelectionKey, selector, state.customAsOfDate, state.timeSlice])

  const handleLoadMore = useCallback(() => {
    if (!api || !page || page.cursor === null || loadingMore) {
      return
    }
    setLoadingMore(true)
    const nextRequest = buildWorldQueryRequest(effectiveState, {
      cursor: page.cursor,
      generation: page.generation
    })
    void api
      .worldQuery({ ...nextRequest, selector, requestId: createNonSecureContextUuid() })
      .then((nextPage) => {
        setPage((prev) => (prev ? mergeWorldPages(prev, nextPage) : nextPage))
        setLoadingMore(false)
      })
      .catch(() => setLoadingMore(false))
  }, [api, effectiveState, loadingMore, page, selector])

  return {
    apiAvailable: Boolean(api),
    effectiveState,
    queryRequest,
    rawPage: page,
    displayPage,
    initialLoading,
    showPendingIndicator,
    loadingMore,
    errorMessage,
    detailHits: detailResult.selectionKey === selectedSelectionKey ? detailResult.hits : [],
    detailLoading: Boolean(detailNodeTarget) && detailResult.selectionKey !== selectedSelectionKey,
    handleLoadMore,
    refresh: () => setRefreshTick((n) => n + 1)
  }
}
