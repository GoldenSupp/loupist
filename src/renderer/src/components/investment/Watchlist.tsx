import { useTranslate } from '@/i18n/use-translate'
import type { InvestmentModel } from './investment-context'
import { useProjectWatch } from './use-project-watch'
import { WatchEditor } from './WatchEditor'

export function Watchlist({
  model,
  initialEntryId
}: {
  model: InvestmentModel
  initialEntryId?: string
}): React.JSX.Element {
  const t = useTranslate()
  const project = useProjectWatch(model.scope)
  const saved = project && typeof project === 'object' ? project : undefined

  return (
    <div className="space-y-4 wrap-anywhere">
      {project === 'opening' ? (
        <p role="status" className="text-xs text-muted-foreground">
          {t('investment.watchOpening', 'Loading watchlist…')}
        </p>
      ) : project === 'denied' ? (
        <p role="alert" className="text-xs text-destructive">
          {t('investment.unavailable', 'This view is unavailable in the current workspace.')}
        </p>
      ) : (
        <WatchEditor
          key={saved ? 'saved' : 'temporary'}
          model={model}
          saved={saved}
          initialEntryId={initialEntryId}
        />
      )}
    </div>
  )
}
