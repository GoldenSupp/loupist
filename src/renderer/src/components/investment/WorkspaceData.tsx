import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { useEffect, useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type {
  Access,
  Control,
  Domain,
  HubSnapshot,
  NotePage,
  Source
} from '../../../../shared/loupist/bridge'
import type { PortfolioSnapshot } from '../../../../shared/loupist/portfolio'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Badge } from '../ui/badge'

export function useWorkspaceData(workspace: string, domain: Domain) {
  const api = window.api?.loupist
  const selector = `id:${workspace}`
  const [access, setAccess] = useState<Access>()
  const [books, setBooks] = useState<PortfolioSnapshot>()
  const [hub, setHub] = useState<HubSnapshot>()
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [revision, reload] = useState(0)
  const generation = useRef(0)
  useEffect(() => {
    function invalidate() {
      generation.current++
    }
    if (!api || !workspace) {
      return
    }
    const ticket = { current: 0 }
    const refresh = () => {
      const id = ++ticket.current
      const requestId = createNonSecureContextUuid()
      void Promise.all([
        api.control({ selector, domain, action: 'access' }),
        domain === 'portfolio'
          ? api.portfolio({ action: 'list', selector, requestId })
          : api.knowledge({ action: 'sources', selector, requestId })
      ])
        .then(([status, data]) => {
          if (id !== ticket.current) {
            return
          }
          setAccess(status)
          if ('books' in data) {
            setBooks(data)
          } else {
            setHub(data)
          }
        })
        .catch(() => {
          if (id !== ticket.current) {
            return
          }
          setAccess(undefined)
          setHub(undefined)
          setBooks(undefined)
          setError(true)
        })
    }
    const stop = api.subscribe((n) => {
      if (n.workspace !== workspace || n.domain !== domain) {
        return
      }
      invalidate()
      if (n.revoked) {
        setAccess(undefined)
        setHub(undefined)
        setBooks(undefined)
      }
      refresh()
    })
    window.addEventListener('focus', refresh)
    refresh()
    return () => {
      ticket.current++
      invalidate()
      stop()
      window.removeEventListener('focus', refresh)
    }
  }, [api, domain, selector, workspace, revision])
  async function run(task: () => Promise<unknown>) {
    if (busy) {
      return
    }
    setBusy(true)
    setError(false)
    try {
      await task()
    } catch {
      setError(true)
    }
    setBusy(false)
    reload((n) => n + 1)
  }
  const disconnect = async (source: string) => {
    generation.current++
    try {
      await api?.knowledge({
        selector,
        action: 'disconnect',
        source,
        requestId: createNonSecureContextUuid()
      })
    } catch {
      setError(true)
    }
    reload((n) => n + 1)
  }
  const manage = (action: Control['action'], id?: string) =>
    run(async () => api?.control({ selector, domain, action, id }))
  return {
    access,
    selector,
    workspace,
    api,
    generation,
    invalidate: () => {
      generation.current++
    },
    books,
    hub,
    busy,
    run,
    manage,
    disconnect,
    error
  }
}
type Data = ReturnType<typeof useWorkspaceData>
export function AccessControls({
  data,
  sync = false,
  settings
}: {
  data: Data
  sync?: boolean
  settings?: () => void
}) {
  const t = useTranslate()
  const { access, busy, error, manage } = data
  const [opened, setOpened] = useState<string>()
  return (
    <div className="space-y-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        {access && (
          <Button
            variant="outline"
            size="xs"
            disabled={busy}
            onClick={() => void manage(access.allowed ? 'deny' : 'allow')}
          >
            {access.allowed
              ? t('investment.access.deny', 'Disable CLI access')
              : t('investment.access.allow', 'Allow workspace CLI access')}
          </Button>
        )}
        {sync && access && (
          <Button
            variant="outline"
            size="xs"
            disabled={busy}
            onClick={() => void manage(access.running ? 'stop' : 'start')}
          >
            {access.running
              ? t('investment.sync.stop', 'Stop script')
              : t('investment.sync.start', 'Run sync script')}
          </Button>
        )}
        {access?.running && sync && (
          <Badge variant="secondary">{t('investment.sync.running', 'Sync active')}</Badge>
        )}
        {error || access?.error ? (
          <p role="alert">
            {access?.error ??
              t('investment.data.failed', 'Workspace data unavailable. Check access and refresh.')}
          </p>
        ) : null}
      </div>
      {data.hub?.pendingDisconnects?.map((id) => (
        <Button key={id} variant="outline" size="xs" onClick={() => void data.disconnect(id)}>
          {t('investment.data.retryDisconnect', 'Folder blocked. Retry disconnect')}
        </Button>
      ))}
      {opened === data.workspace && (
        <p className="text-muted-foreground">
          {t('investment.data.opened', 'Settings opened. Check Sources for a configured server.')}
        </p>
      )}
      {access?.pending
        .filter((item) => !!settings || item.id !== 'setup')
        .map((item) => (
          <div key={item.id} className="space-y-2 rounded-md border p-3">
            {item.blocked ? (
              <p role="alert" className="text-destructive">
                {item.blocked === 'stale'
                  ? t(
                      'investment.data.extractionStale',
                      'This suggestion is out of date. Discard it and extract the passage again.'
                    )
                  : t(
                      'investment.data.failed',
                      'Workspace data unavailable. Check access and refresh.'
                    )}
              </p>
            ) : item.fact ? (
              <div className="space-y-2 [overflow-wrap:anywhere]">
                <div className="flex flex-wrap items-center gap-2 font-medium">
                  <span>{item.fact.from}</span>
                  <Badge
                    variant="secondary"
                    className="max-w-full whitespace-normal [overflow-wrap:anywhere]"
                  >
                    → {item.fact.relation} →
                  </Badge>
                  <span>{item.fact.to}</span>
                </div>
                <blockquote className="scrollbar-sleek max-h-32 overflow-auto whitespace-pre-wrap border-l-2 pl-3">
                  {item.fact.excerpt}
                </blockquote>
                <p className="text-xs text-muted-foreground">
                  {item.fact.title} · {t('investment.programs.revision', 'Revision')}{' '}
                  <span className="font-mono" title={item.fact.revision}>
                    {item.fact.revision.slice(0, 12)}
                  </span>
                </p>
                <details>
                  <summary className="cursor-pointer text-xs text-muted-foreground">
                    {t('investment.programs.payload', 'Original proposal')}
                  </summary>
                  <pre className="scrollbar-sleek mt-2 max-h-48 overflow-auto whitespace-pre-wrap">
                    {item.fact.raw}
                  </pre>
                </details>
              </div>
            ) : (
              <pre className="scrollbar-sleek max-h-48 overflow-auto whitespace-pre-wrap break-words">
                {item.summary}
              </pre>
            )}
            <Button
              size="xs"
              disabled={busy || !!item.blocked}
              onClick={() => {
                if (
                  item.id === 'setup' &&
                  item.preset &&
                  !['obsidian', 'markdown'].includes(item.preset) &&
                  settings
                ) {
                  settings()
                  setOpened(data.workspace)
                }
                void manage('accept', item.id)
              }}
            >
              {t('investment.review.request', 'Review request')}
            </Button>
            <Button
              size="xs"
              variant="ghost"
              disabled={busy}
              onClick={() => void manage('reject', item.id)}
            >
              {t('investment.data.discard', 'Discard')}
            </Button>
          </div>
        ))}
    </div>
  )
}

export function FolderNotes({ source, data }: { source: Source; data: Data }) {
  const t = useTranslate()
  const [query, setQuery] = useState('')
  const [page, setPage] = useState<NotePage>()
  const [note, setNote] = useState<string>()
  const { api, busy, selector, run, generation } = data
  const params = () => ({ selector, source: source.id, requestId: createNonSecureContextUuid() })
  function search(cursor?: number) {
    const id = generation.current
    setNote(undefined)
    void run(async () => {
      const next = await api?.knowledge(
        query
          ? { ...params(), action: 'search', query, cursor }
          : { ...params(), action: 'browse', cursor }
      )
      if (generation.current === id) {
        setPage(next && 'hits' in next ? next : undefined)
      }
    })
  }
  return (
    <div className="space-y-2 px-3.5 py-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{source.name}</span>
        <Button
          size="xs"
          variant="ghost"
          type="button"
          onClick={() => {
            setNote(undefined)
            setPage(undefined)
            void data.disconnect(source.id)
          }}
        >
          {t('investment.notes.disconnect', 'Disconnect')}
        </Button>
      </div>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          search()
        }}
      >
        <Input
          aria-label={t('investment.notes.query', 'Search notes')}
          value={query}
          onChange={(e) => {
            data.invalidate()
            setQuery(e.target.value)
            setPage(undefined)
            setNote(undefined)
          }}
        />
        <Button size="xs" variant="outline" type="submit" disabled={busy}>
          {query ? t('investment.notes.search', 'Search') : t('investment.notes.browse', 'Browse')}
        </Button>
      </form>
      {page?.hits.map((hit) => (
        <Button
          key={hit.objectId}
          variant="ghost"
          size="xs"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const id = generation.current
              const result = await api?.knowledge({
                ...params(),
                action: 'read',
                ref: hit.objectId,
                revision: hit.revision
              })
              if (
                id === generation.current &&
                result &&
                typeof result === 'object' &&
                'text' in result
              ) {
                setNote(String(result.text))
              }
            })
          }
        >
          {hit.location} · {hit.start}
        </Button>
      ))}
      {page && !page.hits.length && (
        <p>{t('investment.notes.none', 'No matching notes on this page.')}</p>
      )}
      {page?.skipped ? (
        <p>
          {t('investment.notes.skipped', 'Skipped files')} · {page.skipped}
        </p>
      ) : null}
      {page?.cursor != null && (
        <Button size="xs" variant="outline" onClick={() => search(page.cursor ?? undefined)}>
          {t('investment.notes.next', 'Next page')}
        </Button>
      )}
      {note && (
        <pre className="scrollbar-sleek max-h-64 overflow-auto whitespace-pre-wrap break-words">
          {note}
        </pre>
      )}
    </div>
  )
}
