import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import type {
  LocalNotesApi,
  NotesResult,
  NotesCommand
} from '../../../../../shared/loupist-obsidian'

type Props = { api: LocalNotesApi; sessionId: string; workspaceId: string; agent: string }

export function LocalNotes({ api, sessionId, workspaceId, agent }: Props) {
  const t = useTranslate()
  const active = useRef<string | null>(null)
  const [attempt, setAttempt] = useState<string | null>(null)
  const [access, setAccess] = useState<Extract<NotesResult, { kind: 'ready' }> | null>(null)
  const [results, setResults] = useState<Extract<NotesResult, { kind: 'search' }> | null>(null)
  const [note, setNote] = useState<Extract<NotesResult, { kind: 'read' }> | null>(null)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [ended, setEnded] = useState(false)
  function reset() {
    active.current = null
    setAttempt(null)
    setAccess(null)
    setResults(null)
    setNote(null)
    setQuery('')
    setBusy(false)
  }
  function cancel() {
    const attempt = active.current
    reset()
    if (attempt) {
      void api.request({ action: 'close', attempt }).catch(() => null)
    }
  }
  useLayoutEffect(() => {
    const off = api.onEnd((id) => {
      if (id === active.current) {
        reset()
        setEnded(true)
      }
    })
    return () => {
      off()
      const attempt = active.current
      active.current = null
      if (attempt) {
        void api.request({ action: 'close', attempt }).catch(() => null)
      }
    }
  }, [api])
  async function run(command: NotesCommand) {
    if (busy) {
      return
    }
    setEnded(false)
    setBusy(true)
    setNote(null)
    const response = await api.request(command).catch(() => null)
    if (command.attempt !== active.current) {
      return
    }
    setBusy(false)
    if (!response) {
      cancel()
      setEnded(true)
    } else if (response.kind === 'ready') {
      setAccess(response)
    } else if (response.kind === 'search') {
      setResults(response)
    } else {
      setNote(response)
    }
  }
  return (
    <section
      className="max-h-64 space-y-2 overflow-auto scrollbar-sleek border-b border-border bg-card p-2 text-sm text-foreground"
      aria-label={t('localNotes.region', 'Obsidian')}
    >
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate">
          {access?.label ?? t('localNotes.title', 'Obsidian · Local Markdown')}
        </span>
        {attempt ? (
          <Button size="xs" variant="secondary" onClick={cancel}>
            {access ? t('localNotes.disconnect', 'Disconnect') : t('localNotes.cancel', 'Cancel')}
          </Button>
        ) : (
          <Button
            size="xs"
            variant="secondary"
            onClick={() => {
              const id = createNonSecureContextUuid()
              active.current = id
              setAttempt(id)
              void run({ action: 'open', sessionId, workspaceId, agent, attempt: id })
            }}
          >
            {t('localNotes.choose', 'Choose this workspace…')}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground" role="status">
        {ended
          ? t(
              'localNotes.off',
              'Access ended or unavailable. Use a live chat in a local project folder with no host servers and an unmanaged local profile.'
            )
          : t(
              'localNotes.local',
              'Search direct Markdown files in this workspace only. Remote sources, edits and provider sharing are unavailable.'
            )}
      </p>
      {attempt && access ? (
        <form
          className="flex gap-1"
          onSubmit={(event) => {
            event.preventDefault()
            if (query.trim() && !busy) {
              void run({ action: 'search', attempt, grant: access.grant, query })
            }
          }}
        >
          <Input
            value={query}
            maxLength={120}
            aria-label={t('localNotes.query', 'Text in notes')}
            onChange={(event) => setQuery(event.target.value)}
          />
          <Button size="sm" type="submit" disabled={busy || !query.trim()}>
            {t('localNotes.search', 'Search')}
          </Button>
        </form>
      ) : null}
      {results && access && attempt ? (
        <div className="flex flex-wrap gap-1">
          {results.hits.map((hit) => (
            <Button
              disabled={busy}
              key={hit.path}
              size="xs"
              variant="outline"
              onClick={() =>
                void run({
                  action: 'read',
                  attempt,
                  grant: access.grant,
                  name: hit.path,
                  line: hit.line
                })
              }
            >
              <bdi>{hit.path}</bdi> · {t('localNotes.line', 'L{{line}}', { line: hit.line })}
            </Button>
          ))}
          {!results.hits.length ? (
            <span>{t('localNotes.empty', 'No matches in the files searched.')}</span>
          ) : null}
          {results.limited ? <span>{t('localNotes.limit', 'Partial search')}</span> : null}
        </div>
      ) : null}
      {note ? (
        <article>
          <div className="break-all font-mono text-2xs text-muted-foreground">
            <bdi>
              {access?.label}/{note.citation.path}
            </bdi>{' '}
            ·{' '}
            {t('localNotes.lines', 'L{{start}}–{{end}}', {
              start: note.citation.line,
              end: note.citation.endLine
            })}{' '}
            · {note.citation.observedAt} · {t('localNotes.digest', 'SHA-256')}{' '}
            {note.citation.sha256}
          </div>
          <p className="whitespace-pre-wrap break-words">{note.excerpt}</p>
          {note.limited ? <span>{t('localNotes.partial', 'Excerpt only')}</span> : null}
        </article>
      ) : null}
    </section>
  )
}
