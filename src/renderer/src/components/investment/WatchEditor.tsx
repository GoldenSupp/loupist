import { useId, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { WatchEntry } from '../../../../shared/desktop-assets'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Candidates, CandidateSummary, CatalogReference, type Choice } from './CatalogReference'
import type { InvestmentModel } from './investment-context'
import { emptyWorkspace, type Asset } from './investment-state'
import type { ReusedEntry, WatchResult, WatchSession, WatchState } from './watch-session'

type Saved = Extract<WatchState, { session: WatchSession }>
type Draft = Asset & Partial<ReusedEntry>

export function WatchEditor({ model, saved }: { model: InvestmentModel; saved?: Saved }) {
  const t = useTranslate()
  const { actions } = model
  const session = saved?.session
  const [draft, setDraft] = useState<Draft>(emptyWorkspace.asset)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<'unavailable' | 'refreshed' | 'changed' | null>(null)
  const [previous, setPrevious] = useState<Omit<Choice, 'token'> | null>(null)
  const needsRead = notice === 'unavailable'
  const full = !!saved && saved.entries.length >= 256
  const asset = session ? draft : model.workspace.asset
  const assets: (Omit<WatchEntry, 'status'> & { status?: WatchEntry['status'] })[] =
    saved?.entries ?? model.assets
  const destination = session?.sessionId
    ? {
        ...model,
        sessions: model.sessions.filter((item) => item.id === session.sessionId),
        canUseSession: (id: string) =>
          id === session.sessionId && session.active() && model.canUseSession(id)
      }
    : model
  function change(value: Draft) {
    if (notice === 'changed') {
      setNotice(null)
    }
    if (session) {
      setDraft(value)
    } else {
      actions.update({ asset: value })
    }
  }
  const [search, setSearch] = useState<'closed' | 'open' | 'navigate'>('closed')
  const name = useRef<HTMLInputElement>(null)
  const resultsId = useId()
  const query = asset.name.trim()
  const invalid =
    !!session &&
    [asset.name, asset.market, asset.currency].some(
      (value) =>
        value.length > 256 || !value.isWellFormed() || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)
    )
  const occupied = draft.name || draft.market || draft.currency || draft.candidate || previous
  const canReuse = !busy && !needsRead && !full && !occupied
  const canSave = !!query && !invalid && !busy && !needsRead && !previous && !full
  const showResults =
    !busy && !needsRead && !invalid && search !== 'closed' && !!query && !asset.candidate
  const fields = {
    name: t('investment.asset', 'Asset or symbol'),
    market: t('investment.market', 'Listing market'),
    currency: t('investment.currency', 'Currency')
  }
  function focusName() {
    name.current?.focus()
  }
  function focusFirst(button: HTMLButtonElement | null) {
    if (button && document.activeElement === name.current) {
      button.focus()
      setSearch('open')
    }
  }
  function select(choice?: Choice) {
    const { name, market, currency } = asset
    if (choice) {
      setPrevious(null)
    }
    change({ name, market, currency, ...choice })
    setSearch('closed')
    focusName()
  }
  async function updateList(
    operation: Promise<WatchResult | ReusedEntry | null>,
    action: 'save' | 'remove' | 'read' | 'reuse',
    removed?: string
  ) {
    const focused = document.activeElement
    setBusy(true)
    const result = await operation
    if (!session?.active()) {
      return
    }
    setBusy(false)
    if (!result) {
      setNotice('changed')
    } else if (result === 'saved' || typeof result === 'object') {
      setNotice(action === 'read' ? 'refreshed' : null)
      if (action === 'read' && previous) {
        setSearch('open')
      }
      if (removed && draft.origin === removed && draft.candidate) {
        setPrevious({ candidate: draft.candidate, stale: draft.stale })
        setDraft({ name: draft.name, market: draft.market, currency: draft.currency })
        setSearch('open')
      }
      if (action === 'save' || action === 'reuse') {
        setDraft(typeof result === 'object' ? result : emptyWorkspace.asset)
        setSearch('closed')
      }
      if (document.activeElement === focused || document.activeElement === document.body) {
        focusName()
      }
    } else {
      setNotice(result === 'unavailable' ? 'unavailable' : null)
      if (action === 'save' && draft.candidate) {
        const { name, market, currency } = draft
        setPrevious({ candidate: draft.candidate, stale: draft.stale })
        setDraft({ name, market, currency })
        setSearch('open')
      }
    }
  }
  function add() {
    if (!canSave) {
      return
    }
    if (session) {
      const { name, market, currency, token } = draft
      if (asset.candidate && !token) {
        setPrevious({ candidate: asset.candidate, stale: draft.stale })
        select()
        setSearch('open')
        return
      }
      void updateList(session.save({ name, market, currency }, token), 'save')
    } else {
      actions.addAsset()
      setSearch('closed')
      focusName()
    }
  }
  return (
    <div className="space-y-4">
      <div
        className="space-y-3"
        onKeyDown={(event) => {
          if (
            !busy &&
            event.key === 'Escape' &&
            !event.nativeEvent.isComposing &&
            event.nativeEvent.keyCode !== 229 &&
            (showResults || asset.candidate)
          ) {
            event.stopPropagation()
            event.preventDefault()
            select()
          }
        }}
      >
        <div className="flex flex-wrap items-end gap-2">
          {(['name', 'market', 'currency'] as const).map((field) => (
            <label key={field} className="grid min-w-24 flex-1 gap-1 text-xs">
              {fields[field]}
              <Input
                ref={field === 'name' ? name : undefined}
                readOnly={busy}
                required={field === 'name'}
                aria-controls={field === 'name' && showResults ? resultsId : undefined}
                autoComplete="off"
                value={asset[field]}
                onChange={(event) => {
                  const value = event.target.value
                  if (field === 'name') {
                    if (session && draft.candidate) {
                      if (value.trim() === query) {
                        change({ ...draft, name: value })
                        return
                      }
                      setPrevious({ candidate: draft.candidate, stale: draft.stale })
                    }
                    setSearch('open')
                    change({ name: value, market: asset.market, currency: asset.currency })
                  } else {
                    change({ ...asset, [field]: value })
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    if (!event.repeat && query) {
                      add()
                    }
                  } else if (
                    field === 'name' &&
                    event.key === 'ArrowDown' &&
                    query &&
                    !asset.candidate
                  ) {
                    event.preventDefault()
                    setSearch('navigate')
                  }
                }}
              />
            </label>
          ))}
          <Button disabled={!canSave} size="sm" onClick={add}>
            {session
              ? asset.candidate || previous
                ? t('investment.saveReference', 'Save with reference')
                : t('investment.saveManual', 'Save as written')
              : asset.candidate
                ? t('investment.addReference', 'Add with reference')
                : t('investment.add', 'Add as written')}
          </Button>
        </div>
        {invalid && (
          <p role="alert">
            {t(
              'investment.watchInvalid',
              'Use up to 256 characters per field without control characters.'
            )}
          </p>
        )}
        {session && (needsRead || full) && (
          <div className="space-y-2">
            <p role="alert">
              {needsRead
                ? t(
                    'investment.watchFailed',
                    'Could not confirm the change. Refresh this list to check what was saved. Your edits will stay here.'
                  )
                : t('investment.watchFull', 'This list has 256 entries. Remove one to make room.')}
            </p>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void updateList(session.refresh(), 'read')}
            >
              {t('investment.refreshWatch', 'Refresh saved list')}
            </Button>
          </div>
        )}
        {notice === 'changed' && (
          <p role="alert">
            {t(
              'investment.reuseChanged',
              'Could not verify this reference. Search again before using it.'
            )}
          </p>
        )}
        {draft.selection && (
          <p role="status">
            {t('investment.reuseDraft', 'Review the copied entry before saving.')}
          </p>
        )}
        {notice === 'refreshed' && (
          <p role="status">
            {t(
              'investment.watchRefreshed',
              'List refreshed. Check the entries before saving again.'
            )}
          </p>
        )}
        {previous && (
          <div className="space-y-1">
            <p role="status">
              {t(
                'investment.watchChanged',
                'Select the reference again or clear it to save as written. Your previous choice is shown below.'
              )}
            </p>
            <CandidateSummary candidate={previous.candidate} stale={previous.stale} />
            <Button
              size="toolbar"
              variant="ghost"
              disabled={busy || needsRead}
              onClick={() => {
                setPrevious(null)
                select()
              }}
            >
              {t('investment.clearReference', 'Clear reference')}
            </Button>
          </div>
        )}
        {asset.candidate ? (
          <div className="space-y-2">
            <CatalogReference
              key={asset.candidate.figi}
              candidate={asset.candidate}
              stale={draft.stale}
              model={destination}
              keepFocus={!!session}
            />
            <Button variant="ghost" size="toolbar" disabled={busy} onClick={() => select()}>
              {t('investment.clearReference', 'Clear reference')}
            </Button>
          </div>
        ) : (
          query &&
          !invalid &&
          !needsRead &&
          !busy && (
            <div className="space-y-1">
              <Button
                size="toolbar"
                variant="ghost"
                className="group"
                aria-expanded={showResults}
                aria-controls={resultsId}
                onClick={() => setSearch(showResults ? 'closed' : 'open')}
              >
                <ChevronRight className="size-3.5 group-aria-expanded:rotate-90" />
                {t('investment.catalogMatches', 'Local OpenFIGI candidates')}
              </Button>
              <div id={resultsId}>
                {showResults && (
                  <Candidates
                    key={query}
                    session={session}
                    query={query}
                    choose={select}
                    back={focusName}
                    focusFirst={search === 'navigate' ? focusFirst : undefined}
                  />
                )}
              </div>
            </div>
          )
        )}
      </div>
      {!assets.length && <p>{t('investment.emptyWatch', 'No assets on this list.')}</p>}
      <ul className="divide-y">
        {assets.map(({ id, asset: item, status, selection, refreshDue }) => (
          <li key={id} className="space-y-2 py-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium whitespace-pre-wrap">{item.name}</p>
                {(!item.candidate || item.market || item.currency) && (
                  <p className="text-xs whitespace-pre-wrap text-muted-foreground">
                    {[
                      item.market || t('investment.unknownMarket', 'Market unspecified'),
                      item.currency || t('investment.unknownCurrency', 'Currency unspecified')
                    ].join(' · ')}
                  </p>
                )}
              </div>
              <Button
                size="toolbar"
                variant="ghost"
                disabled={busy || needsRead}
                onClick={() => {
                  if (session) {
                    void updateList(session.remove(id), 'remove', id)
                  } else {
                    actions.removeAsset(id)
                  }
                }}
              >
                {t('investment.unwatch', 'Remove')}
              </Button>
            </div>
            {status === 'manual' && (
              <p className="text-xs text-muted-foreground">
                {t('investment.manualEntry', 'Manual entry')}
              </p>
            )}
            {(status === 'changed' || status === 'missing') && (
              <p className="text-xs text-muted-foreground">
                {status === 'changed'
                  ? t('investment.referenceChanged', 'Saved reference changed')
                  : t('investment.referenceMissing', 'Saved reference unavailable')}
              </p>
            )}
            {item.candidate && (!session || status === 'current' || status === 'stale') && (
              <CatalogReference
                selection={status === 'current' ? selection : undefined}
                reuse={
                  session && canReuse
                    ? (confirmed) => void updateList(session.reuse(id, confirmed), 'reuse')
                    : undefined
                }
                candidate={item.candidate}
                stale={status === 'stale' || refreshDue}
                model={destination}
                keepFocus={!!session}
              />
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
