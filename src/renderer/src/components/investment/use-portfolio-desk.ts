import { useCallback } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import type { BookInfo, PortfolioCommit } from '../../../../shared/loupist/portfolio'
import { useWorkspaceData } from './WorkspaceData'

export const HISTORY_PAGE_SIZE = 50

export function usePortfolioDesk(workspace: string, enabled: boolean) {
  const t = useTranslate()
  const data = useWorkspaceData(enabled ? workspace : '', 'portfolio')
  const { api, selector, run } = data

  const loadHistory = useCallback(
    async (bookId: string, beforeRevision?: number): Promise<PortfolioCommit[]> => {
      if (!api || !enabled) {
        throw new Error('portfolio_unavailable')
      }
      const result = await api.portfolio({
        action: 'history',
        selector,
        book: bookId,
        limit: HISTORY_PAGE_SIZE,
        ...(beforeRevision !== undefined ? { beforeRevision } : {}),
        requestId: createNonSecureContextUuid()
      })
      return result.history
    },
    [api, enabled, selector]
  )

  const createBook = async (input: {
    name: string
    mode: 'live' | 'paper'
    bookId: string
  }): Promise<boolean> => {
    if (!api) {
      return false
    }
    let created = false
    await run(async () => {
      const receipt = await api.portfolio({
        action: 'create',
        selector,
        book: input.bookId,
        name: input.name,
        mode: input.mode,
        requestId: createNonSecureContextUuid()
      })
      created = receipt.status === 'committed'
    })
    if (created) {
      toast.success(
        t('investment.portfolioView.createdToast', 'Created portfolio {{name}}.', {
          name: input.name
        })
      )
    }
    return created
  }

  const renameBook = async (book: BookInfo, name: string): Promise<boolean> => {
    if (!api) {
      return false
    }
    let renamed = false
    await run(async () => {
      const receipt = await api.portfolio({
        action: 'rename',
        selector,
        book: book.book,
        name: name.trim(),
        ...(book.revision > 0 ? { expectedRevision: book.revision } : {}),
        requestId: createNonSecureContextUuid()
      })
      renamed = receipt.status === 'committed'
    })
    if (renamed) {
      toast.success(t('investment.portfolioView.renamedToast', 'Portfolio renamed.'))
    }
    return renamed
  }

  const deleteBook = async (book: BookInfo): Promise<boolean> => {
    if (!api) {
      return false
    }
    let deleted = false
    await run(async () => {
      const receipt = await api.portfolio({
        action: 'delete',
        selector,
        book: book.book,
        expectedRevision: book.revision,
        requestId: createNonSecureContextUuid()
      })
      deleted = receipt.status === 'committed'
    })
    if (deleted) {
      toast.success(
        t('investment.portfolioView.deletedToast', 'Deleted {{name}}.', { name: book.name })
      )
    }
    return deleted
  }

  return { data, loadHistory, createBook, renameBook, deleteBook }
}
