import { useIntlLocale } from '@/i18n/use-translate'
import type { WatchQuote } from '../../../../shared/desktop-assets'
import { cn } from '@/lib/class-names'
import { formatWatchQuote, watchDeltaToneClass } from './watch-quote-format'

export function WatchQuoteValue({
  quote,
  compact = false
}: {
  quote: WatchQuote
  compact?: boolean
}) {
  const locale = useIntlLocale()
  const value = formatWatchQuote(quote, locale)
  if (!value) {
    return null
  }
  const observed = new Date(quote.observedMs)
  return (
    <span
      data-watch-quote={!compact || undefined}
      data-watch-strip-quote={compact || undefined}
      className={cn(
        'flex min-w-0 flex-col items-end tabular-nums',
        compact ? 'text-2xs' : 'text-xs'
      )}
    >
      <span className="flex w-full flex-wrap items-baseline justify-end gap-x-1.5 font-mono whitespace-normal">
        <span className="font-medium text-foreground wrap-anywhere">{value.priceText}</span>
        <span
          className={cn(
            'text-right empty:hidden @sm:min-w-14 @sm:empty:inline-block',
            watchDeltaToneClass(value.direction)
          )}
        >
          {value.deltaText}
        </span>
      </span>
      <time className="text-2xs text-muted-foreground" dateTime={observed.toISOString()}>
        {observed.toLocaleString(locale, {
          dateStyle: 'short',
          timeStyle: 'medium'
        })}
      </time>
    </span>
  )
}
