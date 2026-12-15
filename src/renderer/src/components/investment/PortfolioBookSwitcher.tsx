import { Undo2 } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { Book, BookInfo } from '../../../../shared/loupist/portfolio'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'

export function PortfolioBookSwitcher({
  books,
  deletedBooks,
  selectedBookId,
  busy,
  onSelectBook,
  onUndoBook
}: {
  books: readonly Book[]
  deletedBooks: readonly BookInfo[]
  selectedBookId: string | null
  busy: boolean
  onSelectBook: (nextBookId: string | null) => void
  onUndoBook: (book: BookInfo) => void
}): React.JSX.Element {
  const t = useTranslate()
  const restorableDeleted = deletedBooks.filter((b) => (b.undoRevision ?? b.revision) > 0)

  return (
    <div className="space-y-2">
      <div
        role="tablist"
        aria-label={t('investment.portfolioView.switcherLabel', 'Portfolios')}
        className="flex flex-wrap items-center gap-1 rounded-md border border-border bg-muted/40 p-1"
      >
        <button
          type="button"
          role="tab"
          data-portfolio-tab="all"
          aria-selected={selectedBookId === null}
          onClick={() => onSelectBook(null)}
          className={
            selectedBookId === null
              ? 'inline-flex items-center gap-1.5 rounded-sm bg-background px-2.5 py-1 text-xs font-medium text-foreground shadow-xs'
              : 'inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground'
          }
        >
          <span>{t('investment.portfolioView.allSummary', 'All portfolios')}</span>
          <span className="font-mono text-2xs tabular-nums text-muted-foreground">
            {books.length}
          </span>
        </button>

        {books.map((book) => {
          const selected = selectedBookId === book.book
          return (
            <button
              key={book.book}
              type="button"
              role="tab"
              data-portfolio-tab={book.book}
              aria-selected={selected}
              onClick={() => onSelectBook(book.book)}
              className={
                selected
                  ? 'inline-flex items-center gap-1.5 rounded-sm bg-background px-2.5 py-1 text-xs font-medium text-foreground shadow-xs'
                  : 'inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground'
              }
            >
              <span className="max-w-36 truncate">{book.name}</span>
              <Badge variant={book.mode === 'paper' ? 'secondary' : 'outline'}>
                {book.mode === 'paper'
                  ? t('investment.programs.paper', 'Paper')
                  : t('investment.chart.status.live', 'Live')}
              </Badge>
              <span className="font-mono text-2xs tabular-nums text-muted-foreground">
                {book.positions.length}
              </span>
            </button>
          )
        })}
      </div>

      {restorableDeleted.length > 0 ? (
        <div className="space-y-1">
          {restorableDeleted.map((book) => (
            <div
              key={book.book}
              data-portfolio-deleted-book={book.book}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-border bg-muted/30 px-3 py-1.5 text-xs text-muted-foreground"
            >
              <span>
                {t('investment.data.deletedBook', 'Deleted portfolio · {{name}}', {
                  name: book.name
                })}
              </span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={busy}
                onClick={() => onUndoBook(book)}
              >
                <Undo2 className="size-3" />
                {t('common.undo', 'Undo')}
              </Button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
