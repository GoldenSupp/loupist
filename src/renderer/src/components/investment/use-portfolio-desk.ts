import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import type {
  BookInfo,
  PortfolioCommit,
  PortfolioSummary,
  Proposal
} from '../../../../shared/loupist/portfolio'
import {
  formatPortfolioTotals,
  isValidPortfolioBookId,
  slugifyPortfolioBookId
} from './portfolio-review'
import { useWorkspaceData } from './WorkspaceData'

export { formatPortfolioTotals, slugifyPortfolioBookId }

export type BookHistoryPageState = {
  entries: PortfolioCommit[]
  hasMore: boolean
  loading: boolean
}

export function usePortfolioDesk(workspace: string, enabled: boolean) {
  const t = useTranslate()
  const data = useWorkspaceData(enabled ? workspace : '', 'portfolio')
  const { api, selector, books, run } = data
  const [summary, setSummary] = useState<PortfolioSummary[]>([])
  const [historyByBook, setHistoryByBook] = useState<Record<string, BookHistoryPageState>>({})
  const historyEpochRef = useRef(0)
  const cursor = books?.cursor

  useEffect(() => {
    historyEpochRef.current += 1
    if (!api || !workspace || !enabled) {
      setSummary([])
      setHistoryByBook({})
      return
    }
    let cancelled = false
    void api
      .portfolio({
        action: 'summary',
        selector,
        requestId: createNonSecureContextUuid()
      })
      .then((result) => {
        if (!cancelled) {
          setSummary(result.summary)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSummary([])
        }
      })
    setHistoryByBook({})
    return () => {
      cancelled = true
    }
  }, [api, cursor, enabled, selector, workspace])

  const loadHistory = useCallback(
    async (bookId: string, beforeRevision?: number) => {
      if (!api || !workspace) {
        return
      }
      const epoch = historyEpochRef.current
      setHistoryByBook((prev) => ({
        ...prev,
        [bookId]: {
          entries: beforeRevision ? (prev[bookId]?.entries ?? []) : [],
          hasMore: prev[bookId]?.hasMore ?? false,
          loading: true
        }
      }))
      try {
        const result = await api.portfolio({
          action: 'history',
          selector,
          book: bookId,
          limit: 50,
          ...(beforeRevision !== undefined ? { beforeRevision } : {}),
          requestId: createNonSecureContextUuid()
        })
        if (historyEpochRef.current !== epoch) {
          return
        }
        setHistoryByBook((prev) => {
          const prior = beforeRevision ? (prev[bookId]?.entries ?? []) : []
          const seen = new Set(prior.map((item) => item.revision))
          const merged = [...prior, ...result.history.filter((item) => !seen.has(item.revision))]
          return {
            ...prev,
            [bookId]: {
              entries: merged,
              hasMore: result.history.length >= 50,
              loading: false
            }
          }
        })
      } catch {
        if (historyEpochRef.current !== epoch) {
          return
        }
        setHistoryByBook((prev) => ({
          ...prev,
          [bookId]: {
            entries: prev[bookId]?.entries ?? [],
            hasMore: false,
            loading: false
          }
        }))
        toast.error(t('investment.portfolioView.historyLoadFailed', 'Could not load history.'))
      }
    },
    [api, selector, t, workspace]
  )

  const createBook = async (input: {
    name: string
    mode: 'live' | 'paper'
    bookId?: string
  }): Promise<string | null> => {
    if (!api) {
      return null
    }
    const existing = [
      ...(books?.books.map((b) => b.book) ?? []),
      ...(books?.deletedBooks.map((b) => b.book) ?? [])
    ]
    const requestedId = input.bookId?.trim() ?? ''
    const resolvedBookId =
      requestedId && isValidPortfolioBookId(requestedId) && !existing.includes(requestedId)
        ? requestedId
        : slugifyPortfolioBookId(input.name, existing)
    let created = false
    await run(async () => {
      await api.portfolio({
        action: 'create',
        selector,
        book: resolvedBookId,
        name: input.name.trim(),
        mode: input.mode,
        requestId: createNonSecureContextUuid()
      })
      created = true
    })
    if (created) {
      toast.success(
        t('investment.portfolioView.createdToast', 'Created portfolio {{name}}.', {
          name: input.name.trim()
        })
      )
      return resolvedBookId
    }
    return null
  }

  const renameBook = async (book: BookInfo, name: string): Promise<boolean> => {
    if (!api) {
      return false
    }
    let renamed = false
    await run(async () => {
      await api.portfolio({
        action: 'rename',
        selector,
        book: book.book,
        name: name.trim(),
        ...(book.revision > 0 ? { expectedRevision: book.revision } : {}),
        requestId: createNonSecureContextUuid()
      })
      renamed = true
    })
    if (renamed) {
      toast.success(t('investment.portfolioView.renamedToast', 'Portfolio renamed.'))
    }
    return renamed
  }

  const undoBook = async (book: BookInfo): Promise<boolean> => {
    if (!api) {
      return false
    }
    let reverted = false
    await run(async () => {
      await api.portfolio({
        action: 'undo',
        selector,
        book: book.book,
        ...(book.revision > 0 ? { expectedRevision: book.revision } : {}),
        requestId: createNonSecureContextUuid()
      })
      reverted = true
    })
    if (reverted) {
      toast.success(t('investment.portfolioView.undoneToast', 'Reverted last portfolio change.'))
    }
    return reverted
  }

  const deleteBook = async (book: BookInfo): Promise<void> => {
    if (!api) {
      return
    }
    let deletedRevision = book.revision + 1
    let deleted = false
    await run(async () => {
      const receipt = await api.portfolio({
        action: 'delete',
        selector,
        book: book.book,
        ...(book.revision > 0 ? { expectedRevision: book.revision } : {}),
        requestId: createNonSecureContextUuid()
      })
      if ('revision' in receipt && typeof receipt.revision === 'number') {
        deletedRevision = receipt.revision
      }
      deleted = true
    })
    if (!deleted) {
      return
    }
    toast.success(
      t('investment.portfolioView.deletedToast', 'Deleted {{name}}.', { name: book.name }),
      {
        action: {
          label: t('common.undo', 'Undo'),
          onClick: () => void undoBook({ ...book, revision: deletedRevision })
        }
      }
    )
  }

  const applyProposal = async (proposal: Proposal): Promise<void> => {
    if (!api) {
      return
    }
    await run(async () =>
      api.portfolio({
        action: 'apply',
        selector,
        proposalId: proposal.id,
        expectedRevision: proposal.frame.baseRevision,
        requestId: createNonSecureContextUuid()
      })
    )
  }

  const discardProposal = async (proposalId: string): Promise<void> => {
    if (!api) {
      return
    }
    await run(async () =>
      api.portfolio({
        action: 'discard',
        selector,
        proposalId,
        requestId: createNonSecureContextUuid()
      })
    )
  }

  return {
    data,
    summary,
    historyByBook,
    loadHistory,
    createBook,
    renameBook,
    deleteBook,
    undoBook,
    applyProposal,
    discardProposal
  }
}
