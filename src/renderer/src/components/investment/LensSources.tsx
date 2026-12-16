import { useState, useEffect, useRef } from 'react'
import { useTranslate, useIntlLocale } from '@/i18n/use-translate'
import { openOwnedHttpLink } from '@/lib/browser/navigation/http-link-routing'
import { Button } from '../ui/button'
import type { LensDetail, LensRow } from './lens-api'
import { LensChecks } from './LensChecks'
import type { LensCall } from './lens-api'

export function LensSources({
  detail,
  request,
  refresh,
  readOnly,
  onCompare,
  workspace,
  backlinks,
  select,
  citation,
  history
}: {
  detail: LensDetail
  request: LensCall
  refresh: () => void
  readOnly: boolean
  onCompare: () => void
  workspace: string
  backlinks: LensRow[]
  select: (id: string) => void
  citation?: { id: string }
  history: (revision: number) => void
}) {
  const locale = useIntlLocale()
  const t = useTranslate()
  const [expanded, setExpanded] = useState<string>()
  const active = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (citation) {
      setExpanded(citation.id)
      active.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [citation])
  const sources = detail.citations.filter((c) => detail.page.body.includes(`[^${c.id}]`))
  return (
    <div className="space-y-4 text-xs">
      <LensChecks {...{ detail, request, refresh, readOnly, onCompare }} />
      <section className="space-y-2 border-t pt-3">
        <h3 className="font-semibold">{t('investment.wiki.sources', 'Sources & backlinks')}</h3>
        {sources.map((c) => (
          <div key={c.id}>
            <button
              type="button"
              ref={c.id === citation?.id ? active : undefined}
              className="w-full rounded-md px-1 py-1 text-left hover:bg-accent aria-expanded:bg-accent"
              aria-expanded={expanded === c.id}
              onClick={() => setExpanded(expanded === c.id ? undefined : c.id)}
            >
              <bdi className="mr-1 text-muted-foreground">[{c.id}]</bdi>
              <bdi>{c.title}</bdi>
            </button>
            {expanded === c.id && (
              <div className="space-y-2 py-2">
                <blockquote dir="auto" className="whitespace-pre-wrap border-l-2 pl-2">
                  {c.quote}
                </blockquote>
                <p className="text-muted-foreground">
                  <bdi>{c.publisher ?? c.title}</bdi> ·{' '}
                  {c.publishedAt ?? new Date(c.capturedAt).toLocaleDateString(locale)}
                </p>
                {c.url && (
                  <Button
                    variant="link"
                    size="xs"
                    className="max-w-full px-0"
                    onClick={() => {
                      if (c.url) {
                        openOwnedHttpLink(c.url, {
                          worktreeId: workspace,
                          sourceOwner: { kind: 'local' }
                        })
                      }
                    }}
                  >
                    <span className="truncate">{new URL(c.url).hostname}</span>
                  </Button>
                )}
              </div>
            )}
          </div>
        ))}
        {backlinks.map((p) => (
          <Button
            size="xs"
            variant="ghost"
            key={p.id}
            className="max-w-full"
            onClick={() => select(p.id)}
          >
            <span className="truncate">↗ {p.title}</span>
          </Button>
        ))}
        {!sources.length && !backlinks.length && (
          <p className="text-muted-foreground">
            {t('investment.wiki.noSources', 'No citations or incoming links yet.')}
          </p>
        )}
      </section>
      <section className="space-y-2 border-t pt-3">
        <h3 className="font-semibold">{t('investment.wiki.evolution', 'Evolution')}</h3>
        <ol className="space-y-1 border-l pl-2">
          {detail.evolution.toReversed().map((e) => (
            <li key={e.id}>
              <button
                type="button"
                className="w-full space-y-1 rounded-md p-1 text-left hover:bg-accent"
                onClick={() => history(e.revision)}
              >
                <span className="block text-2xs text-muted-foreground">
                  v{e.revision} · {new Date(e.recordedAt).toLocaleDateString(locale)} ·{' '}
                  {e.author === 'agent'
                    ? t('investment.wiki.agent', 'Agent')
                    : e.author === 'user'
                      ? t('investment.wiki.you', 'You')
                      : t('investment.wiki.import', 'Imported')}
                </span>
                {e.summary && <bdi className="block">{e.summary}</bdi>}
              </button>
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}
