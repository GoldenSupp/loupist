import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { PortfolioCommit } from '../../../../shared/loupist/portfolio'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import type { BookHistoryPageState } from './use-portfolio-desk'

function commitActionLabel(
  action: PortfolioCommit['action'],
  t: ReturnType<typeof useTranslate>
): string {
  switch (action) {
    case 'create':
      return t('investment.portfolioView.history.create', 'Created')
    case 'rename':
      return t('investment.portfolioView.history.rename', 'Renamed')
    case 'delete':
      return t('investment.portfolioView.history.delete', 'Deleted')
    case 'undo':
      return t('investment.portfolioView.history.undo', 'Reverted')
    case 'snapshot':
      return t('investment.portfolioView.history.snapshot', 'Snapshot')
    case 'delta':
      return t('investment.portfolioView.history.delta', 'Update')
    case 'legacy':
      return t('investment.portfolioView.history.legacy', 'Imported')
  }
}

export function PortfolioHistoryList({
  state,
  onLoadMore
}: {
  state: BookHistoryPageState | undefined
  onLoadMore: (beforeRevision: number) => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const entries = state?.entries ?? []

  if (state?.loading && !entries.length) {
    return (
      <p className="py-2 text-2xs text-muted-foreground">
        {t('investment.portfolioView.historyLoading', 'Loading commit history…')}
      </p>
    )
  }

  if (!entries.length) {
    return (
      <p className="py-2 text-2xs text-muted-foreground">
        {t('investment.portfolioView.historyEmpty', 'No recorded changes yet.')}
      </p>
    )
  }

  const oldestRevision = entries.at(-1)?.revision

  return (
    <div data-portfolio-history="true" className="space-y-1.5 border-t border-border pt-2.5">
      <div className="scrollbar-sleek max-h-56 divide-y divide-border overflow-y-auto rounded-md border border-border bg-background/60">
        {entries.map((commit) => {
          const timestampUs = commit.committedUs ?? commit.observedUs
          const formattedTime =
            timestampUs > 0
              ? new Date(Math.floor(timestampUs / 1000)).toLocaleString(locale, {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit'
                })
              : ''
          return (
            <div
              key={commit.revision}
              className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 text-2xs"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono font-medium text-foreground">r{commit.revision}</span>
                <Badge variant="outline">{commitActionLabel(commit.action, t)}</Badge>
                {commit.upserts > 0 || commit.removed > 0 ? (
                  <span className="font-mono text-muted-foreground">
                    +{commit.upserts} / -{commit.removed}
                  </span>
                ) : null}
                {commit.revertedRevision !== undefined ? (
                  <span className="font-mono text-muted-foreground">
                    {t('investment.portfolioView.history.revertedFrom', '← r{{revision}}', {
                      revision: commit.revertedRevision
                    })}
                  </span>
                ) : null}
              </div>
              {formattedTime ? (
                <span className="font-mono tabular-nums text-muted-foreground">
                  {formattedTime}
                </span>
              ) : null}
            </div>
          )
        })}
      </div>
      {state?.hasMore && oldestRevision !== undefined ? (
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={state.loading}
          onClick={() => onLoadMore(oldestRevision)}
        >
          {t('investment.portfolioView.loadEarlierHistory', 'Load earlier commits')}
        </Button>
      ) : null}
    </div>
  )
}
