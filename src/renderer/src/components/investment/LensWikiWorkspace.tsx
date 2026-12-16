import { useState, useEffect, useReducer, useRef } from 'react'
import { BookOpen, PanelRight } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { parseLoupistObjectLink } from '../../../../shared/loupist/object-link'
import type { LensRequest } from '../../../../shared/loupist/lens-request'
import { Button } from '../ui/button'
import { Sheet, SheetContent, SheetTitle } from '../ui/sheet'
import type { LensDraft } from './investment-state'
import type { InvestmentModel } from './investment-context'
import { openWikiObject } from './open-chat-object'
import type { LensComparisonSeed } from './world-canvas/WorldInspectorPanel'
import { LensLibrary, NewLensPage } from './LensLibrary'
import { LensDocument } from './LensDocument'
import { LensSources } from './LensSources'
import { loadLibrary, loadPage, useLensRead, type LensCall } from './lens-api'

type Props = {
  model: InvestmentModel
  request: LensCall
  initialPageId?: string
  seed: LensComparisonSeed | null
  clearSeed: () => void
}
export function LensWikiWorkspace(props: Props) {
  const [version, refresh] = useReducer((n) => n + 1, 0)
  const [epoch, reset] = useReducer((n) => n + 1, 0)
  const workspace = props.model.scope.workspace
  useEffect(
    () =>
      window.api.loupist?.subscribe((notice) => {
        if (notice.workspace !== workspace || notice.domain !== 'knowledge') {
          return
        }
        if (notice.revoked) {
          reset()
        }
        refresh()
      }),
    [workspace]
  )
  return <Wiki key={epoch} {...props} version={version} refresh={refresh} />
}

function Wiki({
  model,
  request,
  initialPageId,
  seed,
  clearSeed,
  version,
  refresh
}: Props & { version: number; refresh: () => void }) {
  const t = useTranslate()
  const [selection, setSelection] = useState(seed ? 'new' : initialPageId)
  const [mode, setMode] = useState('document')
  const [panel, setPanel] = useState<'library' | 'details'>()
  const [citation, setCitation] = useState<{ id: string }>()
  const [revision, setRevision] = useState<number>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [reset, resetEditor] = useReducer((n) => n + 1, 0)
  const right = useRef<HTMLElement>(null)
  const library = useLensRead('library', version, () => loadLibrary(request))
  const pages = library?.data?.pages
  const first = pages?.[0]?.id
  useEffect(() => {
    if (!selection && first) {
      setSelection(first)
    }
  }, [selection, first])
  const id = selection ?? ''
  const historical = mode === 'history'
  const current = useLensRead(
    !id || id === 'new' ? '' : JSON.stringify([id, historical]),
    version,
    () => loadPage(request, id, historical)
  )
  const { detail, rules, backlinks } = current?.data ?? {}
  const page = detail?.page
  const key = page?.id ?? id
  const head = page ?? rules
  const drafts = model.workspace.lensDrafts?.get(model.tabId ?? '') ?? new Map<string, LensDraft>()
  const draft = drafts.get(key)
  const stale = !!draft && !!head && draft.revision !== head.revision
  const readOnly = !!page && (page.archived || page.id.startsWith('thesis/migrated-'))
  function select(next: string, compare = false) {
    if (pending) {
      return
    }
    clearSeed()
    setPanel(undefined)
    setCitation(undefined)
    setRevision(undefined)
    setError('')
    setMode(compare ? 'compare' : 'document')
    setSelection(next)
  }
  function follow(url: string) {
    const target = parseLoupistObjectLink(url)
    if (target?.kind === 'lens') {
      select(target.pageId ?? target.id ?? first ?? '')
    } else if (!openWikiObject(url, model.scope)) {
      toast.error(t('investment.wiki.linkError', 'This link is unavailable in this workspace.'))
    }
  }
  function change(body: string) {
    if (!head || pending || readOnly) {
      return
    }
    model.actions.lensDraft(
      key,
      body === head.body ? undefined : { body, revision: draft?.revision ?? head.revision }
    )
  }
  function discard() {
    model.actions.lensDraft(key, undefined, draft)
    resetEditor()
    setError('')
  }
  async function write(command: LensRequest, after?: () => void) {
    if (pending) {
      return
    }
    setPending(true)
    setError('')
    try {
      const result = await request(command)
      if (
        result &&
        typeof result === 'object' &&
        'status' in result &&
        result.status === 'staged_conflict'
      ) {
        setError(t('investment.wiki.staged', 'This change needs review. Your draft is still here.'))
      } else {
        after?.()
        toast.success(t('investment.wiki.saved', 'Saved in Lens'))
      }
    } catch (reason) {
      setError(
        String(reason).includes('lens_revision_conflict')
          ? t(
              'investment.wiki.conflictError',
              'The revision changed or this link already exists. Review the latest version before saving.'
            )
          : String(reason).includes('citation')
            ? t(
                'investment.wiki.invalidCitation',
                'A citation has no matching source. Check its reference before saving.'
              )
            : t(
                'investment.wiki.saveError',
                'Could not save. Check project access and the size of your text, then try again.'
              )
      )
    }
    setPending(false)
    refresh()
  }
  const save = () =>
    draft &&
    void write(
      rules
        ? { action: 'rules.set', input: { expectedRevision: draft.revision, markdown: draft.body } }
        : {
            action: 'page.patch',
            id: key,
            expectedRevision: draft.revision,
            input: { body: draft.body }
          },
      discard
    )
  const unavailable = (
    <div className="space-y-2 p-3 text-xs">
      <p role="alert">
        {t(
          'investment.wiki.unavailable',
          'Unable to open this page. Check access or select another page.'
        )}
      </p>
      <Button variant="outline" size="xs" onClick={refresh}>
        {t('investment.wiki.retry', 'Try again')}
      </Button>
    </div>
  )
  const loading = (
    <p className="p-3 text-xs text-muted-foreground">
      {t('investment.wiki.loading', 'Opening Lens…')}
    </p>
  )
  if (!library?.data) {
    return library?.error ? unavailable : loading
  }
  const rail = (
    <LensLibrary
      workspace={model.scope.workspace}
      library={library.data}
      {...{ request, refresh, select, version, drafts }}
      current={key}
    />
  )
  const details = detail && backlinks && (
    <LensSources
      key={key}
      {...{ detail, request, refresh, readOnly, backlinks, select, citation }}
      workspace={model.scope.workspace}
      onCompare={() => {
        setMode('compare')
        setPanel(undefined)
      }}
      history={(r) => {
        setRevision(r)
        setMode('history')
        setPanel(undefined)
      }}
    />
  )
  const showDetails = () => {
    if (!right.current?.offsetWidth) {
      setPanel('details')
    }
  }
  const disabled = pending || !!draft || readOnly
  return (
    <div className="@container" data-lens-wiki="">
      <div className="flex h-[calc(100dvh-12rem)] min-h-96 gap-4 border-t pt-3">
        <aside className="hidden w-52 shrink-0 border-r pr-3 @2xl:block">
          {panel !== 'library' && rail}
        </aside>
        <main className="scrollbar-sleek min-w-0 flex-1 overflow-y-auto pr-1">
          <div className="mx-auto max-w-[74ch] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-1 empty:hidden">
              <Button
                variant="outline"
                size="xs"
                className="@2xl:hidden"
                onClick={() => setPanel('library')}
              >
                <BookOpen />
                {t('investment.wiki.pages', 'Lens pages')}
              </Button>
              {details && (
                <Button
                  variant="outline"
                  size="xs"
                  className="ml-auto @[1000px]:hidden"
                  onClick={showDetails}
                >
                  <PanelRight />
                  {t('investment.wiki.details', 'Checks & sources')}
                </Button>
              )}
            </div>
            {error && (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            )}
            {id === 'new' || (!id && !first) ? (
              <NewLensPage
                seed={seed}
                busy={pending}
                create={(req, next, compare) => void write(req, () => select(next, compare))}
                cancel={() => select(first ?? 'rules')}
              />
            ) : !head ? (
              current?.error ? (
                unavailable
              ) : (
                loading
              )
            ) : (
              <LensDocument
                key={key}
                {...{
                  model,
                  head,
                  page,
                  rules,
                  detail,
                  pending,
                  readOnly,
                  disabled,
                  draft,
                  stale,
                  discard,
                  save,
                  change,
                  write,
                  mode,
                  setMode,
                  revision,
                  setRevision,
                  reset,
                  request,
                  refresh,
                  follow
                }}
                pages={library.data.pages}
                suggestions={current?.data?.suggestions ?? []}
                onCitation={(ref) => {
                  setCitation({ id: ref })
                  showDetails()
                }}
              />
            )}
          </div>
        </main>
        {details && (
          <aside
            ref={right}
            className="scrollbar-sleek hidden w-72 shrink-0 overflow-y-auto border-l pl-3 @[1000px]:block"
          >
            {panel !== 'details' && details}
          </aside>
        )}
      </div>
      <Sheet
        open={!!panel}
        onOpenChange={(open) => {
          if (!open) {
            setPanel(undefined)
          }
        }}
      >
        <SheetContent side={panel === 'library' ? 'left' : 'right'}>
          <div className="scrollbar-sleek flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
            <SheetTitle>
              {panel === 'library'
                ? t('investment.wiki.pages', 'Lens pages')
                : t('investment.wiki.details', 'Checks & sources')}
            </SheetTitle>
            {panel === 'library' ? rail : details}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}
