import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Translate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import type { WorldHit, WorldPage, WorldQuery } from '../../../../../shared/loupist/world-query'
import {
  buildWorldQueryRequest,
  INITIAL_WORLD_EXPLORER_STATE,
  filterWorldPage,
  type WorldExplorerState
} from './world-explorer-state'

type QueryKey = { selector: string; host: string; queryRequest: WorldQuery; refreshTick: number }

function mergeWorldPages(base: WorldPage, next: WorldPage): WorldPage {
  const seenNodes = new Set(base.nodes.map((node) => node.id))
  const seenEdges = new Set(base.edges.map((edge) => edge.id))
  const seenHits = new Set(base.hits.map((hit) => hit.revisionId))
  const nodes = [...base.nodes, ...next.nodes.filter((n) => !seenNodes.has(n.id))]
  const edges = [...base.edges, ...next.edges.filter((e) => !seenEdges.has(e.id))]
  // Advance a whole window when the combined canvas would exceed its primitive budget.
  if (
    nodes.length > 150 ||
    nodes.length + edges.length > 350 ||
    base.collapsed !== next.collapsed
  ) {
    return next
  }
  const hits = [...base.hits, ...next.hits.filter((h) => !seenHits.has(h.revisionId))]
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
  const [result, setResult] = useState<{
    key: QueryKey
    page: WorldPage | null
    failure?: 'unavailable' | 'disabled' | 'setup-required' | 'missing-binary'
  } | null>(null)
  const [initialLoading, setInitialLoading] = useState(() => Boolean(api))
  const [showPendingIndicator, setShowPendingIndicator] = useState(false)
  const [pendingPage, setPendingPage] = useState<WorldPage | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)
  const [detailResult, setDetailResult] = useState<{
    page: WorldPage
    selectionKey: string
    hits: WorldHit[]
  } | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(state.searchText), 180)
    return () => clearTimeout(timer)
  }, [state.searchText])

  const effectiveState = useMemo(
    () => ({ ...state, searchText: debouncedSearch }),
    [debouncedSearch, state]
  )
  const {
    searchMode,
    pathsOpen,
    pathFrom,
    pathTo,
    community,
    focusEntity,
    timeSlice,
    customAsOfDate
  } = state
  const queryRequest: WorldQuery = useMemo(
    () =>
      buildWorldQueryRequest({
        ...INITIAL_WORLD_EXPLORER_STATE,
        searchText: debouncedSearch,
        searchMode,
        pathsOpen,
        pathFrom,
        pathTo,
        community,
        focusEntity,
        timeSlice,
        customAsOfDate
      }),
    [
      debouncedSearch,
      searchMode,
      pathsOpen,
      pathFrom,
      pathTo,
      community,
      focusEntity,
      timeSlice,
      customAsOfDate
    ]
  )
  const key = useMemo(
    () => ({ selector, host, queryRequest, refreshTick }),
    [selector, host, queryRequest, refreshTick]
  )
  const page = api && result?.key === key ? result.page : null
  const loadingMore = Boolean(page && pendingPage === page)
  const invalidate = useCallback(() => {
    setResult(null)
    setDetailResult(null)
    setPendingPage(null)
    setRefreshTick((n) => n + 1)
  }, [])

  const fail = useCallback(
    (message: string) => {
      const code = message.split(/:\s*/).at(-1)
      const failure =
        code === 'denied'
          ? 'unavailable'
          : code === 'setup-required' ||
              code === 'missing-binary' ||
              code === 'disabled' ||
              code === 'unavailable'
            ? code
            : undefined
      setResult({ key, page: null, failure })
      setDetailResult(null)
    },
    [key]
  )

  useEffect(() => {
    if (!api) {
      return
    }
    let active = true
    setPendingPage(null)
    setDetailResult(null)
    const pendingTimer = setTimeout(() => setShowPendingIndicator(true), 200)
    void api
      .worldQuery({
        ...key.queryRequest,
        selector: key.selector,
        requestId: createNonSecureContextUuid()
      })
      .then((response) => {
        if (active) {
          setResult({ key, page: response })
        }
      })
      .catch((err: unknown) => {
        if (active) {
          const msg = err instanceof Error ? err.message.trim() : ''
          fail(msg)
        }
      })
      .finally(() => {
        clearTimeout(pendingTimer)
        if (active) {
          setInitialLoading(false)
          setShowPendingIndicator(false)
        }
      })
    return () => {
      active = false
      clearTimeout(pendingTimer)
    }
  }, [api, key, fail])

  useEffect(() => {
    if (!api) {
      return
    }
    return api.subscribe((notice) => {
      if (
        notice.workspace === workspace &&
        notice.domain === 'knowledge' &&
        !notice.chatKnowledge
      ) {
        invalidate()
      }
    })
  }, [api, workspace, invalidate])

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
    if (!api || !detailNodeTarget || !page) {
      return
    }
    let active = true
    const { asOf } = queryRequest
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
        if (active && res.generation === page.generation) {
          setDetailResult({ page, selectionKey: selectedSelectionKey, hits: res.hits })
        } else if (active) {
          invalidate()
        }
      })
      .catch((err: unknown) => {
        if (active) {
          const msg = err instanceof Error ? err.message.trim() : ''
          fail(msg)
        }
      })
    return () => {
      active = false
    }
  }, [api, detailNodeTarget, selectedSelectionKey, selector, page, queryRequest, invalidate, fail])

  const handleLoadMore = useCallback(() => {
    if (!api || !page || page.cursor === null || loadingMore) {
      return
    }
    setPendingPage(page)
    void api
      .worldQuery({
        ...queryRequest,
        selector,
        cursor: page.cursor,
        generation: page.generation,
        requestId: createNonSecureContextUuid()
      })
      .then((next) => {
        setResult((current) => {
          if (
            current?.key !== key ||
            current.page !== page ||
            next.generation !== page.generation
          ) {
            return current
          }
          return { key, page: mergeWorldPages(page, next) }
        })
      })
      .catch(() => {
        setResult((current) =>
          current?.key === key && current.page === page ? { key, page: null } : current
        )
      })
      .finally(() => setPendingPage((pending) => (pending === page ? null : pending)))
  }, [api, key, loadingMore, page, queryRequest, selector])

  const detail =
    page && detailResult?.page === page && detailResult.selectionKey === selectedSelectionKey
      ? detailResult
      : null

  return {
    apiAvailable: Boolean(api),
    failure: result?.key === key ? result.failure : undefined,
    effectiveState,
    queryRequest,
    rawPage: page,
    displayPage,
    initialLoading,
    showPendingIndicator,
    loadingMore,
    errorMessage:
      result?.key === key && !result.page && !result.failure
        ? t('investment.worldCanvas.queryFailed', 'Could not load matching World records.')
        : null,
    detailHits: detail?.hits ?? [],
    detailLoading: Boolean(detailNodeTarget) && !detail,
    handleLoadMore,
    refresh: invalidate
  }
}
