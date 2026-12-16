import { useEffect, useState } from 'react'
import { CircleAlert, NotebookPen, Plus, SlidersHorizontal } from 'lucide-react'
import { viewLabels } from './investment-labels'
import { useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { pageId } from '../../../../shared/loupist/lens-id'
import { Button } from '../ui/button'
import { Textarea } from '../ui/textarea'
import { Input } from '../ui/input'
import { Badge } from '../ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { pageList, useLensRead, type LensCall, type loadLibrary } from './lens-api'
import { LensExchange } from './LensExchange'
import type { LensComparisonSeed } from './world-canvas/WorldInspectorPanel'
import type { LensRequest } from '../../../../shared/loupist/lens-request'

function useKindNames() {
  const t = useTranslate()
  return {
    entity: t('investment.wiki.entity', 'Entity'),
    theme: t('investment.wiki.theme', 'Theme'),
    thesis: t('investment.wiki.thesis', 'Thesis'),
    comparison: t('investment.wiki.comparison', 'Comparison'),
    method: t('investment.wiki.method', 'Method'),
    note: t('investment.wiki.note', 'Note')
  }
}
export function NewLensPage({
  seed,
  busy,
  create,
  cancel
}: {
  seed: LensComparisonSeed | null
  busy: boolean
  create: (request: LensRequest, id: string, compare: boolean) => void
  cancel: () => void
}) {
  const t = useTranslate()
  const names = useKindNames()
  const [title, setTitle] = useState(seed?.subjectLabel ?? '')
  const [kind, setKind] = useState(seed ? 'comparison' : 'note')
  const [peers, setPeers] = useState(seed?.peers.map((p) => p.label).join('\n') ?? '')
  const [slug, setSlug] = useState<string>()
  const [fallback] = useState(() => createNonSecureContextUuid().slice(0, 10))
  const path =
    slug ??
    (title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 72)
      .replace(/-$/, '') ||
      fallback)
  const prefix = `${kind}/`
  const address = `loupist:lens/${prefix}`
  const id = prefix + path
  const valid = pageId.safeParse(id).success && !id.startsWith('thesis/migrated-')
  const entity = (name: string) => ({ key: name, name })
  return (
    <form
      className="mx-auto max-w-md space-y-4 py-6 text-xs"
      onSubmit={(event) => {
        event.preventDefault()
        if (!valid || busy || !title.trim()) {
          return
        }
        const entities =
          kind === 'entity'
            ? [entity(title.trim())]
            : seed && kind === 'comparison'
              ? [entity(seed.subjectLabel)]
              : []
        const others =
          kind === 'comparison' || kind === 'entity'
            ? [
                ...new Set(
                  peers
                    .split('\n')
                    .map((s) => s.trim())
                    .filter((s) => s && !entities.some((e) => e.name === s))
                )
              ].map(entity)
            : []
        create(
          {
            action: 'page.create',
            input: { id, kind, title: title.trim(), body: '', entities, peers: others }
          },
          id,
          kind === 'comparison'
        )
      }}
    >
      <h2 className="text-base font-semibold">{t('investment.wiki.new', 'New page')}</h2>
      <label className="grid gap-1">
        {t('investment.wiki.title', 'Title')}
        <Input value={title} required maxLength={512} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <Select value={kind} onValueChange={setKind}>
        <SelectTrigger className="w-full" aria-label={t('investment.wiki.kind', 'Page type')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(names).map(([key, name]) => (
            <SelectItem key={key} value={key}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <label className="grid gap-1">
        {t('investment.wiki.address', 'Page link')}
        <span className="flex items-center gap-1 text-muted-foreground">
          {address}
          <Input
            variant="code"
            value={path}
            aria-invalid={!valid}
            onChange={(e) => setSlug(e.target.value)}
          />
        </span>
      </label>
      {!valid && (
        <p role="alert">
          {t(
            'investment.wiki.badAddress',
            'Use a unique name with lowercase letters, numbers and hyphens.'
          )}
        </p>
      )}
      {(kind === 'entity' || kind === 'comparison') && (
        <label className="grid gap-1">
          {t('investment.wiki.peers', 'Peers, one per line')}
          <Textarea value={peers} onChange={(e) => setPeers(e.target.value)} />
        </label>
      )}
      <div className="flex gap-1">
        <Button size="sm" type="submit" disabled={busy || !valid || !title.trim()}>
          {t('investment.wiki.create', 'Create page')}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={cancel}>
          {t('investment.cancel', 'Cancel')}
        </Button>
      </div>
    </form>
  )
}

export function LensLibrary({
  workspace,
  library,
  request,
  refresh,
  select,
  current,
  version,
  drafts
}: {
  workspace: string
  library: Awaited<ReturnType<typeof loadLibrary>>
  request: LensCall
  refresh: () => void
  select: (id: string) => void
  current: string
  version: number
  drafts: ReadonlyMap<string, unknown>
}) {
  const t = useTranslate()
  const names = useKindNames()
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 180)
    return () => clearTimeout(timer)
  }, [query])
  const results = useLensRead(debounced, version, () =>
    pageList(request, { action: 'search', query: debounced })
  )
  const pages = debounced ? (results?.data ?? []) : library.pages
  const attention = pages.filter((p) => library.attention.has(p.id))
  function rows(list: typeof pages) {
    return list.map((p) => (
      <button
        type="button"
        key={p.id}
        title={p.title}
        data-current={p.id === current}
        aria-current={p.id === current ? 'page' : undefined}
        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-accent data-[current=true]:bg-accent data-[current=true]:font-medium"
        onClick={() => select(p.id)}
      >
        <bdi className="truncate">{p.title}</bdi>
        {drafts.has(p.id) && <NotebookPen className="size-3 shrink-0" />}
      </button>
    ))
  }
  return (
    <nav
      className="flex h-full min-h-0 flex-col gap-3 text-xs"
      aria-label={t('investment.wiki.pages', 'Lens pages')}
    >
      <div className="flex items-center justify-between gap-1">
        <h2 className="font-semibold">{viewLabels(t).lens}</h2>
        <Button variant="outline" size="xs" onClick={() => select('new')}>
          <Plus />
          {t('investment.wiki.new', 'New page')}
        </Button>
      </div>
      <Input
        value={query}
        maxLength={512}
        placeholder={t('investment.wiki.search', 'Find pages')}
        aria-label={t('investment.wiki.search', 'Find pages')}
        className="h-8"
        onChange={(e) => setQuery(e.target.value)}
      />
      <button
        type="button"
        className="flex w-full items-center gap-2 rounded-md px-2 py-1 hover:bg-accent aria-current:bg-accent"
        aria-current={current === 'rules' ? 'page' : undefined}
        onClick={() => select('rules')}
      >
        <SlidersHorizontal className="size-3.5" />
        {t('investment.wiki.rules', 'My Rules')}
        <Badge variant="compactOutline" className="ml-auto">
          {library.rulesEnabled ? t('investment.wiki.on', 'On') : t('investment.wiki.off', 'Off')}
        </Badge>
      </button>
      <div className="scrollbar-sleek min-h-0 flex-1 space-y-3 overflow-y-auto">
        {library.alertsUnavailable && (
          <p>{t('investment.wiki.alertsUnavailable', 'Check alerts are unavailable.')}</p>
        )}
        {library.legacyUnavailable && (
          <p className="text-muted-foreground">
            {t(
              'investment.wiki.revoked',
              'Some older pages are unavailable because access to their sources could not be verified.'
            )}
          </p>
        )}
        {attention.length > 0 && (
          <section>
            <h3 className="mb-1 flex items-center gap-1 px-2 text-2xs font-semibold uppercase tracking-wider">
              <CircleAlert className="size-3" />
              {t('investment.wiki.attention', 'Needs attention')}
            </h3>
            {rows(attention)}
          </section>
        )}
        {Object.entries(names).map(([kind, label]) => {
          const list = pages.filter((p) => p.kind === kind)
          return list.length ? (
            <section key={kind}>
              <h3 className="mb-1 flex items-center justify-between px-2 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                {label}
                <span className="tabular-nums">{list.length}</span>
              </h3>
              {rows(list)}
            </section>
          ) : null
        })}
        {results?.error ? (
          <p role="alert">{t('investment.wiki.searchFailed', 'Search unavailable. Try again.')}</p>
        ) : (
          results?.data?.length === 0 && (
            <p>{t('investment.wiki.noResults', 'No matching pages.')}</p>
          )
        )}
      </div>
      <div className="border-t pt-2">
        <LensExchange workspace={workspace} domain="lens" request={request} refresh={refresh} />
      </div>
    </nav>
  )
}
