import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import type { BookInfo, PortfolioSummary } from '../../../../shared/loupist/portfolio'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Textarea } from '../ui/textarea'
import type { InvestmentModel } from './investment-context'
import { PortfolioBookDetail } from './PortfolioBookDetail'
import { CreatePortfolioDialog, RenamePortfolioDialog } from './PortfolioBookDialogs'
import { PortfolioBookSwitcher } from './PortfolioBookSwitcher'
import { PortfolioHeaderControls, type PortfolioRoute } from './PortfolioHeaderControls'
import { exactTotal } from './portfolio-review'
import { ChatDraft, SessionChoices } from './SessionChoices'
import { formatPortfolioTotals, usePortfolioDesk } from './use-portfolio-desk'
import { WorkspaceBooks } from './WorkspaceBooks'

function AllPortfoliosOverview({
  books,
  summary,
  pendingCount,
  locale,
  onSelectBook
}: {
  books: ReturnType<typeof usePortfolioDesk>['data']['books']
  summary: readonly PortfolioSummary[]
  pendingCount: number
  locale: string
  onSelectBook: (bookId: string) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const activeBooks = books?.books ?? []
  if (!activeBooks.length) {
    return null
  }
  const activePositions = activeBooks.flatMap((book) => book.positions)
  const cashPositions = activePositions.filter((row) => row.isCash)
  const primaryCash = cashPositions[0]
  const formattedCash =
    cashPositions.length &&
    cashPositions.every(
      (row) => row.currency === primaryCash.currency && row.unit === primaryCash.unit
    )
      ? `${exactTotal(
          cashPositions.map((row) => row.quantity.value),
          locale
        )} ${primaryCash.currency ?? ''}`.trim()
      : null

  const summaryByBook = new Map(summary.map((item) => [item.book, item]))
  const totalValuationText = formatPortfolioTotals(
    summary.flatMap((item) => item.valuation),
    locale
  )
  const totalPnlText = formatPortfolioTotals(
    summary.flatMap((item) => item.unrealizedPnl),
    locale
  )

  return (
    <div data-portfolio-overview="true" className="space-y-3">
      <div className="grid grid-cols-1 gap-2.5 @md:grid-cols-3">
        <div className="rounded-lg border border-border bg-card px-3.5 py-2.5">
          <p className="text-2xs text-muted-foreground">
            {t('investment.portfolioView.kpi.booksAndPositions', 'Portfolios · Positions')}
          </p>
          <p className="mt-0.5 break-all font-mono text-base font-semibold tabular-nums text-foreground">
            {activeBooks.length} · {activePositions.length}
          </p>
          {pendingCount > 0 ? (
            <p className="mt-0.5 text-2xs text-status-warning-text">
              {t('investment.portfolioView.kpi.pendingChanges', '{{count}} pending review', {
                count: pendingCount
              })}
            </p>
          ) : null}
        </div>
        <div className="rounded-lg border border-border bg-card px-3.5 py-2.5">
          <p className="text-2xs text-muted-foreground">
            {totalValuationText
              ? t('investment.portfolioView.kpi.valuation', 'Total valuation')
              : t('investment.portfolioView.kpi.cash', 'Cash')}
          </p>
          <p className="mt-0.5 break-all font-mono text-base font-semibold tabular-nums text-foreground">
            {totalValuationText ?? formattedCash ?? '—'}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-card px-3.5 py-2.5">
          <p className="text-2xs text-muted-foreground">
            {totalPnlText
              ? t('investment.portfolioView.kpi.unrealizedPnl', 'Unrealized P&L')
              : t('investment.portfolioView.kpi.cash', 'Cash')}
          </p>
          <p className="mt-0.5 break-all font-mono text-base font-semibold tabular-nums text-foreground">
            {totalPnlText ?? formattedCash ?? '—'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 @lg:grid-cols-2">
        {activeBooks.map((book) => {
          const bookSummary = summaryByBook.get(book.book)
          const bookValuation = bookSummary
            ? formatPortfolioTotals(bookSummary.valuation, locale)
            : null
          const bookPnl = bookSummary
            ? formatPortfolioTotals(bookSummary.unrealizedPnl, locale)
            : null
          return (
            <button
              key={book.book}
              type="button"
              data-portfolio-summary-card={book.book}
              onClick={() => onSelectBook(book.book)}
              className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3.5 text-left transition-colors hover:border-ring/50 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="truncate text-sm font-medium text-foreground">{book.name}</span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Badge variant={book.mode === 'paper' ? 'secondary' : 'outline'}>
                    {book.mode === 'paper'
                      ? t('investment.programs.paper', 'Paper')
                      : t('investment.chart.status.live', 'Live')}
                  </Badge>
                  <Badge variant="outline">r{book.revision}</Badge>
                </div>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-muted-foreground">
                <span className="font-mono tabular-nums">
                  {t('investment.portfolioView.positionCount', '{{count}} positions', {
                    count: book.positions.length
                  })}
                </span>
                {bookValuation || bookPnl ? (
                  <span className="font-mono tabular-nums text-foreground">
                    {[bookValuation, bookPnl].filter(Boolean).join(' · ')}
                  </span>
                ) : null}
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function PortfolioSurface({ model }: { model: InvestmentModel }): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [route, setRoute] = useState<PortfolioRoute>(null)
  const [target, setTarget] = useState<string | null>(null)
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [renamingBook, setRenamingBook] = useState<BookInfo | null>(null)

  const isLocal = model.scope.host === 'local'
  const showBooks = isLocal && !!window.api?.loupist
  const desk = usePortfolioDesk(model.scope.workspace, showBooks)
  const snapshot = desk.data.books
  const books = snapshot?.books ?? []
  const deletedBooks = snapshot?.deletedBooks ?? []
  const hasBooks =
    showBooks && !!(books.length || snapshot?.pending.length || snapshot?.superseded?.length)
  const effectiveBookId =
    selectedBookId !== null && books.some((b) => b.book === selectedBookId) ? selectedBookId : null
  const selectedBook =
    effectiveBookId !== null ? books.find((b) => b.book === effectiveBookId) : null

  const session = model.sessions.find((item) => item.id === target)
  const statement = model.workspace.statements.get(session?.id ?? '') ?? ''

  const cancel = (): void => {
    setRoute(null)
    setTarget(null)
  }

  return (
    <section
      className="min-w-0 space-y-4"
      onKeyDown={(event) => {
        if (!isImeOwnedKeyboardEvent(event) && event.key === 'Escape' && route) {
          event.stopPropagation()
          event.preventDefault()
          cancel()
        }
      }}
    >
      <PortfolioHeaderControls
        route={route}
        showCreate={showBooks}
        onOpenCreate={() => setCreateOpen(true)}
        onSelectRoute={(next) => {
          setTarget(null)
          setRoute(next)
        }}
        onCancelRoute={cancel}
      />

      {showBooks &&
      (books.length > 0 || deletedBooks.some((b) => (b.undoRevision ?? b.revision) > 0)) ? (
        <PortfolioBookSwitcher
          books={books}
          deletedBooks={deletedBooks}
          selectedBookId={effectiveBookId}
          busy={desk.data.busy}
          onSelectBook={setSelectedBookId}
          onUndoBook={(book) => void desk.undoBook(book)}
        />
      ) : null}

      {showBooks && <WorkspaceBooks data={desk.data} />}

      {effectiveBookId === null ? (
        <AllPortfoliosOverview
          books={snapshot}
          summary={desk.summary}
          pendingCount={snapshot?.pending.length ?? 0}
          locale={locale}
          onSelectBook={(bookId) => setSelectedBookId(bookId)}
        />
      ) : selectedBook ? (
        <PortfolioBookDetail
          book={selectedBook}
          busy={desk.data.busy}
          historyState={desk.historyByBook[selectedBook.book]}
          onRename={setRenamingBook}
          onUndo={(book) => void desk.undoBook(book)}
          onDelete={(book) => void desk.deleteBook(book)}
          onLoadHistory={(bookId, beforeRevision) => void desk.loadHistory(bookId, beforeRevision)}
          onOpenRecord={() => setRoute('record')}
          onOpenConnect={() => setRoute('connect')}
        />
      ) : null}

      {!hasBooks && !route ? (
        <div
          data-portfolio-empty="true"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-4"
        >
          <div className="space-y-0.5">
            <p className="text-sm font-medium text-foreground">
              {t('investment.noHoldingsTitle', 'No portfolio holdings yet')}
            </p>
            <p className="text-xs text-muted-foreground">
              {t(
                'investment.portfolioEmptyHint',
                'Create a portfolio, record holdings in chat, or connect a read-only CSV or MCP source.'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {showBooks ? (
              <Button type="button" size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="size-3.5" />
                {t('investment.portfolioView.newPortfolio', 'New portfolio')}
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant={showBooks ? 'outline' : 'default'}
              onClick={() => setRoute('record')}
            >
              {t('investment.record', 'Describe holdings in chat')}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setRoute('connect')}>
              {t('investment.connect', 'Connect MCP / CSV / Script')}
            </Button>
          </div>
        </div>
      ) : null}

      {(route === 'record' || route === 'connect') && !session ? (
        <SessionChoices sessions={model.sessions} choose={setTarget} cancel={cancel} />
      ) : null}

      {(route === 'record' || route === 'connect') && session ? (
        <div className="space-y-3 rounded-lg border border-border bg-card p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-foreground">{session.label}</p>
            <Button variant="ghost" size="xs" onClick={() => setTarget(null)}>
              {t('investment.changeSession', 'Change chat')}
            </Button>
          </div>
          {route === 'record' ? (
            <label className="grid gap-1.5 text-xs text-muted-foreground">
              {t('investment.statement', 'Describe holdings, changes, or quantities to summarize.')}
              <Textarea
                value={statement}
                onChange={(event) => model.actions.statement(session.id, event.target.value)}
              />
            </label>
          ) : null}
          {route === 'connect' || statement.trim() ? (
            <ChatDraft
              model={model}
              session={session}
              text={
                route === 'record'
                  ? [
                      t(
                        'investment.recordPrompt',
                        'Record the holdings or changes I specify in my Loupist portfolio. Ask if the portfolio or changes are unclear. Leave unknowns blank. Do not trade or connect to any account.'
                      ),
                      statement
                    ].join('\n\n')
                  : t(
                      'investment.connectPrompt',
                      'Help me plan a read-only portfolio connection. Explain the required fields and permissions without requesting secrets, connecting or placing orders.'
                    )
              }
            />
          ) : null}
        </div>
      ) : null}

      {showBooks ? (
        <>
          <CreatePortfolioDialog
            open={createOpen}
            busy={desk.data.busy}
            onOpenChange={setCreateOpen}
            onSubmit={async (input) => {
              const createdId = await desk.createBook(input)
              if (createdId) {
                setCreateOpen(false)
                setSelectedBookId(createdId)
                return true
              }
              return false
            }}
          />
          <RenamePortfolioDialog
            key={renamingBook ? `${renamingBook.book}:${renamingBook.revision}` : 'closed'}
            book={renamingBook}
            busy={desk.data.busy}
            onClose={() => setRenamingBook(null)}
            onSubmit={async (book, name) => {
              const saved = await desk.renameBook(book, name)
              if (saved) {
                setRenamingBook(null)
              }
            }}
          />
        </>
      ) : null}
    </section>
  )
}
