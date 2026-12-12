import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { CatalogAsset, searchAssetCatalog } from '../../../../shared/asset-catalog'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { CandidateSummary, CatalogReference } from './CatalogReference'
import type { InvestmentModel } from './investment-context'

function loadAssetCatalog() {
  return import('../../../../shared/asset-catalog')
}

function Candidates({
  query,
  choose,
  back,
  focusFirst
}: {
  query: string
  choose: (candidate: CatalogAsset) => void
  back: () => void
  focusFirst?: (button: HTMLButtonElement | null) => void
}) {
  const t = useTranslate()
  const [catalog, setCatalog] = useState<{ searchAssetCatalog: typeof searchAssetCatalog } | null>()
  useEffect(() => {
    let active = true
    void loadAssetCatalog().then(
      (loaded) => {
        if (active) {
          setCatalog(loaded)
        }
      },
      () => {
        if (active) {
          setCatalog(null)
        }
      }
    )
    return () => {
      active = false
    }
  }, [])
  const results = useMemo(() => {
    if (!catalog) {
      return catalog
    }
    try {
      return catalog.searchAssetCatalog(query, 12)
    } catch {
      return null
    }
  }, [catalog, query])
  return (
    <div className="min-w-0 space-y-1">
      <p role="status" className="text-xs text-muted-foreground">
        {results?.length ? (
          <span className="sr-only">
            {t('investment.candidateCount', 'Showing {{number}} local matches', {
              number: results.length
            })}
          </span>
        ) : results === null ? (
          t(
            'investment.catalogUnavailable',
            'Local catalog unavailable. You can still add your entry.'
          )
        ) : (
          results?.length === 0 &&
          t(
            'investment.catalogEmpty',
            'No local matches. Try another name or add your entry as written.'
          )
        )}
      </p>
      {!!results?.length && (
        <div className="scrollbar-sleek max-h-64 overflow-y-auto rounded-md border p-1">
          {results.map((candidate, index) => (
            <Button
              key={candidate.figi}
              ref={index === 0 ? focusFirst : undefined}
              variant="ghost-inset"
              size="menu"
              className="h-auto w-full justify-start text-left whitespace-normal"
              onClick={() => choose(candidate)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault()
                  const next =
                    event.key === 'ArrowDown'
                      ? event.currentTarget.nextElementSibling
                      : event.currentTarget.previousElementSibling
                  if (next instanceof HTMLButtonElement) {
                    next.focus()
                  } else if (event.key === 'ArrowUp') {
                    back()
                  }
                }
              }}
            >
              <CandidateSummary candidate={candidate} />
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}

export function Watchlist({ model }: { model: InvestmentModel }) {
  const t = useTranslate()
  const {
    assets,
    actions,
    workspace: { asset }
  } = model
  const [search, setSearch] = useState<'closed' | 'open' | 'navigate'>('closed')
  const name = useRef<HTMLInputElement>(null)
  const resultsId = useId()
  const query = asset.name.trim()
  const showResults = search !== 'closed' && !!query && !asset.candidate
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
  function select(candidate?: CatalogAsset) {
    actions.update({ asset: { ...asset, candidate } })
    setSearch('closed')
    focusName()
  }
  function add() {
    actions.addAsset()
    setSearch('closed')
    focusName()
  }
  return (
    <div className="space-y-4">
      <p className="text-settings-detail text-muted-foreground">
        {t(
          'investment.watchHelp',
          'Search OpenFIGI offline or add a name as written. The watchlist keeps duplicates and does not track holdings or prices.'
        )}
      </p>
      <div
        className="space-y-3"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && (showResults || asset.candidate)) {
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
                required={field === 'name'}
                aria-controls={field === 'name' && showResults ? resultsId : undefined}
                autoComplete="off"
                value={asset[field]}
                onChange={(event) => {
                  const value = event.target.value
                  if (field === 'name') {
                    setSearch('open')
                    actions.update({ asset: { ...asset, name: value, candidate: undefined } })
                  } else {
                    actions.update({ asset: { ...asset, [field]: value } })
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
          <Button disabled={!query} size="sm" onClick={add}>
            {asset.candidate
              ? t('investment.addReference', 'Add with reference')
              : t('investment.add', 'Add as written')}
          </Button>
        </div>
        {asset.candidate ? (
          <div className="space-y-2">
            <CatalogReference
              key={asset.candidate.figi}
              candidate={asset.candidate}
              model={model}
            />
            <Button variant="ghost" size="toolbar" onClick={() => select()}>
              {t('investment.clearReference', 'Clear reference')}
            </Button>
          </div>
        ) : (
          query && (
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
        {assets.map(({ id, asset: item }) => (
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
              <Button size="toolbar" variant="ghost" onClick={() => actions.removeAsset(id)}>
                {t('investment.unwatch', 'Remove')}
              </Button>
            </div>
            {item.candidate && <CatalogReference candidate={item.candidate} model={model} />}
          </li>
        ))}
      </ul>
    </div>
  )
}
