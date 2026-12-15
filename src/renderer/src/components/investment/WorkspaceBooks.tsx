import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import type { Position } from '../../../../shared/rpc-contract/loupist-params'
import { portfolioUnit, proposalDiff } from './portfolio-review'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import { SecuritySurface } from '../ui/security-surface'
import type { useWorkspaceData } from './WorkspaceData'

function Positions({ rows }: { rows: Position[] }) {
  return (
    <div className="min-w-0 flex-1 divide-y divide-border">
      {rows.map((row) => (
        <div
          className="flex flex-wrap items-center justify-between gap-2 py-1.5"
          key={row.positionId}
        >
          <span className="break-all font-medium">
            {row.name}{' '}
            <span className="text-muted-foreground">
              {[
                row.market,
                row.positionId.toLowerCase() !== row.name.toLowerCase() &&
                  !(row.isCash && row.positionId.toUpperCase() === row.currency) &&
                  row.positionId
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
          <span className="min-w-0 font-mono tabular-nums wrap-anywhere">
            {row.quantity.value} {portfolioUnit(row)}
          </span>
        </div>
      ))}
    </div>
  )
}
export function WorkspaceBooks({ data }: { data: ReturnType<typeof useWorkspaceData> }) {
  const t = useTranslate()
  const { books, selector, busy, api, run } = data
  if (!data.error && !books?.superseded?.length && !books?.pending.length) {
    return null
  }
  return (
    <div className="space-y-3 text-xs">
      {data.error && (
        <p role="alert">
          {books
            ? t(
                'investment.portfolioView.changeFailed',
                'Could not save the change. Check the latest portfolio and try again.'
              )
            : t('investment.data.failed', 'Workspace data unavailable. Refresh and try again.')}
        </p>
      )}
      {books?.superseded?.map((p) => (
        <details key={p.id} className="break-all text-muted-foreground">
          <summary>
            {p.frame.book} ·{' '}
            {t(
              'investment.data.superseded',
              'Superseded by revision {{revision}}. Submit a new proposal against the latest book.',
              { revision: p.supersededBy }
            )}
          </summary>
          <pre className="whitespace-pre-wrap">{JSON.stringify(p.frame, null, 2)}</pre>
        </details>
      ))}
      {books?.pending.map((p) => (
        <SecuritySurface key={p.id}>
          <section className="space-y-2 rounded-lg border border-dashed border-status-warning-border bg-status-warning-background/25 p-3">
            <p className="break-all font-medium text-status-warning-text">
              {p.frame.book} ·{' '}
              {books.pending.length === 1
                ? t('investment.tree.proposed', '1 pending')
                : t('investment.data.review', 'Pending review')}
            </p>
            <p>
              {p.frame.kind} · {t('investment.data.revision', 'Revision')} {p.frame.baseRevision}
            </p>
            {(p.undo ||
              p.frame.observedUs <
                (books.books.find((b) => b.book === p.frame.book)?.observedUs ?? 0)) && (
              <p className="text-status-warning-text">
                {t(
                  'investment.data.resetClock',
                  'Approval resets the book event time. History is retained.'
                )}
              </p>
            )}
            <div className="scrollbar-sleek max-h-72 overflow-auto divide-y divide-border font-mono">
              {proposalDiff(
                p,
                books.books.find((b) => b.book === p.frame.book)
              ).map(({ field, before, after }) => (
                <div key={field} className="grid grid-cols-3 gap-2 break-all py-1">
                  <span>{field}</span>
                  <span className="text-muted-foreground">{before}</span>
                  <span>→ {after}</span>
                </div>
              ))}
            </div>
            {p.before.length > 0 && (
              <>
                <p className="text-muted-foreground">
                  {t('investment.data.before', 'Current positions')} ({p.before.length})
                </p>
                <Positions rows={p.before} />
                <p className="text-muted-foreground">
                  {t('investment.data.after', 'Proposed positions')} ({p.after.length})
                </p>
              </>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Positions rows={p.after} />
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="xs"
                  disabled={busy}
                  onClick={() =>
                    void run(async () =>
                      api?.portfolio({
                        action: 'apply',
                        proposalId: p.id,
                        expectedRevision: p.frame.baseRevision,
                        selector,
                        requestId: createNonSecureContextUuid()
                      })
                    )
                  }
                >
                  {p.before.length > 1 || p.after.length > 1
                    ? t('investment.data.apply', 'Apply changes')
                    : t('investment.ledger.apply', 'Apply')}
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    void run(async () =>
                      api?.portfolio({
                        action: 'discard',
                        proposalId: p.id,
                        selector,
                        requestId: createNonSecureContextUuid()
                      })
                    )
                  }
                >
                  {t('investment.holdingDiscard', 'Discard')}
                </Button>
              </div>
            </div>
            <details className="text-muted-foreground">
              <summary>{t('investment.data.frame', 'Full change')}</summary>
              <pre className="scrollbar-sleek max-h-60 overflow-auto whitespace-pre-wrap break-all">
                {JSON.stringify(p.frame, null, 2)}
              </pre>
            </details>
          </section>
        </SecuritySurface>
      ))}
    </div>
  )
}
