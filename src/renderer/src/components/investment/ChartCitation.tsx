import { useTranslate } from '@/i18n/use-translate'
import { useMemo, useState } from 'react'
import { Quote, X } from 'lucide-react'
import { compareLatest, type ChartState, type CitationSnapshot } from '../../../../shared/chart'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '../ui/dropdown-menu'
import { addQuoteToWorkspaceChat } from '../native-chat/selection-quotes/native-chat-workspace-selection'
import type { InvestmentModel } from './investment-context'
import { chartBarCount, chartFieldLabels, chartSource, chartTime } from './chart-labels'

export function ChartCitation({
  model,
  snapshot,
  state,
  hide,
  pinned
}: {
  model: InvestmentModel
  snapshot: CitationSnapshot
  state: ChartState
  hide: () => void
  pinned: boolean
}) {
  const t = useTranslate()
  const [draft, setDraft] = useState('')
  const [compare, setCompare] = useState(false)
  const [error, setError] = useState(false)
  const {
    objectRef: { id },
    tf,
    bars,
    from,
    to,
    events
  } = snapshot
  const changes = useMemo(
    () => (state.tf === tf ? compareLatest(snapshot, state) : []),
    [state, snapshot, tf]
  )
  const range = `${id} · ${tf} · ${chartTime(from)}${to === from ? '' : ` – ${chartTime(to)}`}`
  const source = chartSource(t, snapshot)
  const labels = chartFieldLabels(t)
  const count = chartBarCount(t, bars.length)
  const details = [
    source,
    ...[...events, ...snapshot.drawings.flatMap((d) => (d.event ? [d.event] : []))].map((e) =>
      t('investment.chart.eventDates', '{{text}} · Event {{event}} · Published {{published}}', {
        text: e.text,
        event: e.eventDate,
        published: e.publishedAt ?? t('investment.chart.unknown', 'unknown')
      })
    )
  ]
    .filter(Boolean)
    .join(' · ')
  const quote = [
    range,
    details,
    t(
      'investment.chart.citationVersion',
      'Chart revision {{citation}} · data v{{version}} · {{bars}}',
      {
        citation: snapshot.id,
        version: snapshot.revision,
        bars: count
      }
    ),
    `${labels.close} ${bars[0].close}${bars.length > 1 ? ` → ${bars.at(-1)!.close}` : ''}`,
    draft
  ]
    .filter(Boolean)
    .join('\n')
  const append = (sessionId: string) => {
    if (
      !model.canUseSession(sessionId) ||
      !addQuoteToWorkspaceChat(
        model.scope.workspace,
        { kind: 'structured-session', sessionId },
        quote
      )
    ) {
      setError(true)
      return
    }
    setError(false)
    setDraft('')
  }
  return (
    <div className="space-y-1 border-t bg-card px-3 py-2 text-xs">
      {changes.length > 0 && (
        <div className="max-h-20 overflow-auto scrollbar-sleek">
          <Button size="toolbar" variant="outline" onClick={() => setCompare(!compare)}>
            {changes.length === 1
              ? t('investment.chart.compareOne', 'Compare latest · 1 change')
              : t('investment.chart.compareLatest', 'Compare latest · {{total}} changes', {
                  total: changes.length
                })}
          </Button>
          {compare &&
            changes.map((c) => (
              <div className="font-mono" key={c.timestamp + c.field}>
                {chartTime(c.timestamp)} · {labels[c.field]} {c.before ?? '—'} → {c.after ?? '—'}
              </div>
            ))}
        </div>
      )}
      <div className="flex items-center gap-1">
        <Button
          variant="secondary"
          size="pill"
          className="min-w-0 max-w-full shrink"
          title={snapshot.id}
          onClick={() =>
            model.openObject(
              { kind: 'chart', objectId: id, revision: pinned ? undefined : snapshot.id },
              'focus'
            )
          }
        >
          <Quote />
          <span className="truncate">
            {range} · {count} · {snapshot.id.slice(0, 8)}
          </span>
        </Button>
        <span
          className="hidden min-w-0 flex-1 truncate text-muted-foreground @lg:block"
          title={details}
        >
          {details.slice(source.length + 3) || source}
        </span>
        {!pinned && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t('investment.chart.dismiss', 'Dismiss citation')}
            onClick={hide}
          >
            <X />
          </Button>
        )}
      </div>
      <div className="flex items-center gap-2">
        <Input
          aria-label={t('investment.chart.question', 'Chart question')}
          className="h-7 min-w-0 flex-1"
          placeholder={t('investment.chart.ask', 'Ask about the selected bars…')}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="toolbar">{t('investment.chart.draft', 'Add to draft')}</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {model.sessions.map((s) => (
              <DropdownMenuItem key={s.id} onSelect={() => append(s.id)}>
                {s.label}
              </DropdownMenuItem>
            ))}
            {!model.sessions.length && (
              <DropdownMenuItem disabled>
                {t('investment.chart.chat', 'Open a workspace chat to attach this range')}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => void navigator.clipboard.writeText(quote)}>
              {t('investment.chart.copy', 'Copy citation and question')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {error && (
        <p role="alert">{t('investment.chart.unavailable', 'The chat is no longer available.')}</p>
      )}
    </div>
  )
}
