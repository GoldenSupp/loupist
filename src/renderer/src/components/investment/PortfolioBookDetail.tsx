import { useEffect, useState } from 'react'
import { History, Pencil, Trash2, Undo2 } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { Book, BookInfo } from '../../../../shared/loupist/portfolio'
import type { Position } from '../../../../shared/rpc-contract/loupist-params'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { exactTotal } from './portfolio-review'
import { PortfolioHistoryList } from './PortfolioHistoryList'
import type { BookHistoryPageState } from './use-portfolio-desk'
import { formatWatchQuote, watchDeltaToneClass } from './watch-quote-format'

function PositionRow({ row, locale }: { row: Position; locale: string }): React.JSX.Element {
  const t = useTranslate()
  const quote = formatWatchQuote(
    row.quote
      ? {
          price: row.quote.price,
          changePercent: row.quote.changePercent,
          currency: row.currency ?? undefined
        }
      : undefined,
    locale
  )
  const valuationText = row.valuation
    ? `${exactTotal([row.valuation.amount.value], locale)} ${row.valuation.currency || row.valuation.unit}`.trim()
    : null
  const pnlRaw = row.unrealizedPnl?.amount.value ?? ''
  const pnlNegative = pnlRaw.startsWith('-')
  const pnlZero = /^0(?:\.0+)?$/.test(pnlRaw)
  const pnlText = row.unrealizedPnl
    ? `${!pnlNegative && !pnlZero ? '+' : ''}${exactTotal([pnlRaw], locale)} ${row.unrealizedPnl.currency || row.unrealizedPnl.unit}`.trim()
    : null
  const metaText = [
    row.market,
    row.positionId.toLowerCase() !== row.name.toLowerCase() &&
      !(row.isCash && row.positionId.toUpperCase() === row.currency) &&
      row.positionId
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-2 text-xs">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium text-foreground break-all">{row.name}</span>
          {row.isCash ? (
            <Badge variant="outline">{t('investment.portfolioView.cashBadge', 'Cash')}</Badge>
          ) : null}
          {metaText ? (
            <span className="font-mono text-2xs text-muted-foreground">{metaText}</span>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-baseline justify-end gap-4 font-mono tabular-nums">
        <span className="text-foreground">
          {row.quantity.value} {row.unit}
          {row.currency && row.currency !== row.unit.toUpperCase() ? ` ${row.currency}` : ''}
        </span>
        {quote ? (
          <span className="text-foreground">
            {quote.priceText}
            {quote.deltaText ? (
              <span className={cn('ml-1.5', watchDeltaToneClass(quote.direction))}>
                {quote.deltaText}
              </span>
            ) : null}
          </span>
        ) : null}
        {valuationText ? (
          <span className="font-medium text-foreground">{valuationText}</span>
        ) : null}
        {pnlText ? (
          <span
            className={cn(
              pnlZero
                ? 'text-muted-foreground'
                : pnlNegative
                  ? 'text-destructive'
                  : 'text-status-success'
            )}
          >
            {pnlText}
          </span>
        ) : null}
      </div>
    </div>
  )
}

export function PortfolioBookDetail({
  book,
  busy,
  historyState,
  onRename,
  onUndo,
  onDelete,
  onLoadHistory,
  onOpenRecord,
  onOpenConnect
}: {
  book: Book
  busy: boolean
  historyState: BookHistoryPageState | undefined
  onRename: (book: BookInfo) => void
  onUndo: (book: BookInfo) => void
  onDelete: (book: BookInfo) => void
  onLoadHistory: (bookId: string, beforeRevision?: number) => void
  onOpenRecord: () => void
  onOpenConnect: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [historyOpen, setHistoryOpen] = useState(false)
  const canUndo = (book.undoRevision ?? book.revision) > 0

  useEffect(() => {
    if (historyOpen && !historyState) {
      onLoadHistory(book.book)
    }
  }, [book.book, historyOpen, historyState, onLoadHistory])

  return (
    <section
      data-portfolio-book-detail={book.book}
      className="space-y-3 rounded-lg border border-border bg-card p-3.5 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-foreground break-all">{book.name}</h2>
          <Badge variant={book.mode === 'paper' ? 'secondary' : 'outline'}>
            {book.mode === 'paper'
              ? t('investment.programs.paper', 'Paper')
              : t('investment.chart.status.live', 'Live')}
          </Badge>
          <Badge variant="outline">r{book.revision}</Badge>
          {book.stale ? (
            <Badge variant="warning">{t('investment.data.stale', 'Snapshot required')}</Badge>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={busy}
            data-portfolio-rename={book.book}
            onClick={() => onRename(book)}
          >
            <Pencil className="size-3" />
            {t('investment.portfolioView.renameAction', 'Rename')}
          </Button>
          {canUndo ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={busy}
              data-portfolio-undo={book.book}
              onClick={() => onUndo(book)}
            >
              <Undo2 className="size-3" />
              {t('common.undo', 'Undo')}
            </Button>
          ) : null}
          <Button
            type="button"
            size="xs"
            variant={historyOpen ? 'secondary' : 'ghost'}
            aria-expanded={historyOpen}
            data-portfolio-history-toggle={book.book}
            onClick={() => {
              setHistoryOpen((prev) => !prev)
            }}
          >
            <History className="size-3" />
            {t('investment.portfolioView.historyAction', 'History')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={busy}
            data-portfolio-delete={book.book}
            onClick={() => onDelete(book)}
          >
            <Trash2 className="size-3" />
            {t('investment.portfolioView.deleteAction', 'Delete')}
          </Button>
        </div>
      </div>

      {book.positions.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 py-2 text-muted-foreground">
          <span>
            {t('investment.portfolioView.emptyBookHint', 'No positions in this portfolio yet.')}
          </span>
          <div className="flex items-center gap-1.5">
            <Button type="button" size="xs" variant="outline" onClick={onOpenRecord}>
              {t('investment.record', 'Describe holdings in chat')}
            </Button>
            <Button type="button" size="xs" variant="ghost" onClick={onOpenConnect}>
              {t('investment.connect', 'Connect MCP / CSV / Script')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="divide-y divide-border">
          {book.positions.map((row) => (
            <PositionRow key={row.positionId} row={row} locale={locale} />
          ))}
        </div>
      )}

      {historyOpen ? (
        <PortfolioHistoryList
          state={historyState}
          onLoadMore={(beforeRevision) => onLoadHistory(book.book, beforeRevision)}
        />
      ) : null}

      <details className="text-2xs text-muted-foreground">
        <summary className="cursor-pointer">{t('investment.ledger.source', 'Source')}</summary>
        <p className="mt-1 font-mono break-all">{book.stream}</p>
      </details>
    </section>
  )
}
