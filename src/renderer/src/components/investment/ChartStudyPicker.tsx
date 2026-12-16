import { useRef, useState } from 'react'
import {
  BookmarkPlus,
  Code2,
  EyeOff,
  Import,
  Layers,
  Plus,
  SlidersHorizontal,
  Star,
  Trash2
} from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { ChartCoverage, ChartState, ChartTemplate } from '../../../../shared/chart'
import {
  catalog,
  createStudy,
  instanceSpec,
  type IndicatorSpec,
  type StudyInstance
} from '../../../../shared/chart-compute'
import { studies, type Study } from '../../../../shared/rpc-contract/chart-params'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList
} from '../ui/command'
import { Button } from '../ui/button'
import type { ScriptRecord, ScriptVersion } from '../../../../shared/chart-script/contracts'
import type { ChartScriptTarget } from './chart-script-editor'
import { ChartScriptLibrary } from './ChartScriptLibrary'
import { ChartTemplateDialog, type TemplateEdit } from './ChartTemplateDialog'
import { AgentBadge, StudyAction } from './ChartStudyActions'
import {
  hasVisiblePlots,
  studyName,
  studySummary,
  studyUnavailable,
  studyVisible,
  type RunChart
} from './chart-studies'
import {
  CHART_PRESETS_KEY,
  DEFAULT_CHART_PRESET_PREFS,
  useInvestmentViewPrefs
} from './investment-view-prefs'

type Tab = 'scripts' | 'history' | 'all' | 'favorites' | 'attached' | 'templates'

function legacyPreset(value: unknown): Study[] | undefined {
  if (!Array.isArray(value) || !value.every((s): s is Study => studies.includes(s))) {
    return undefined
  }
  return [...new Set(value)]
}

export default function ChartStudyPicker({
  state,
  coverage,
  run,
  close,
  edit,
  editScript,
  initialTab
}: {
  state: ChartState
  coverage: ChartCoverage
  run: RunChart
  close: () => void
  edit: (study: StudyInstance) => void
  editScript: (target: ChartScriptTarget) => void
  initialTab: Tab
}) {
  const t = useTranslate()
  const [scripts, setScripts] = useState<Omit<ScriptRecord, 'source'>[]>([])
  const [history, setHistory] = useState<ScriptVersion[]>([])
  const [tab, setTab] = useState<Tab>(initialTab)
  const [query, setQuery] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const [template, setTemplate] = useState<TemplateEdit>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [prefs, savePrefs] = useInvestmentViewPrefs(CHART_PRESETS_KEY, DEFAULT_CHART_PRESET_PREFS)
  const favorites = Array.isArray(prefs.favorites) ? prefs.favorites : []
  const legacy = legacyPreset(prefs.savedStudies)
  const { studies: attached, templates = [], templateVersion, layoutRevision } = state
  if (template) {
    return (
      <ChartTemplateDialog
        edit={template}
        state={state}
        coverage={coverage}
        run={run}
        cancel={() => setTemplate(undefined)}
        complete={() => {
          if (template.legacyStudies) {
            savePrefs({ savedStudies: null })
          }
          if (template.action === 'template-apply') {
            close()
          } else {
            setTemplate(undefined)
          }
        }}
      />
    )
  }
  const tabs = [
    ['all', t('investment.study.builtIn', 'Built-in')],
    ['scripts', t('investment.script.mine', 'My Scripts')],
    ['history', t('investment.script.history', 'Script history')],
    ['favorites', t('investment.study.favorites', 'Favorites')],
    ['attached', t('investment.study.onChart', 'On chart')],
    ['templates', t('investment.study.templates', 'Templates')]
  ] as const
  const groups = [
    ['trend', t('investment.study.trend', 'Trend')],
    ['momentum', t('investment.study.momentum', 'Momentum')],
    ['volume', t('investment.chart.colVolume', 'Volume')],
    ['volatility', t('investment.study.volatility', 'Volatility & strength')]
  ] as const
  const title = t('investment.chart.indicators', 'Indicators')
  const search =
    tab === 'scripts' || tab === 'history'
      ? t('investment.script.search', 'Search scripts…')
      : tab === 'templates'
        ? t('investment.study.findTemplate', 'Search templates…')
        : t('investment.study.search', 'Search indicators…')
  const limit = attached.length >= 24
  function add(spec: IndicatorSpec) {
    if (busy) {
      return
    }
    setBusy(true)
    setError('')
    run({ action: 'study-add', type: spec.type, layoutRevision }, close, (message) => {
      setBusy(false)
      setError(message)
    })
  }
  function catalogItem(spec: IndicatorSpec) {
    const { type } = spec
    const name = studyName(t, spec)
    const favorite = favorites.includes(type)
    const unavailable = studyUnavailable(t, createStudy(type, 'preview', 'user'), coverage)
    return (
      <div key={type} className="hidden items-center has-[[cmdk-item]]:flex">
        <StudyAction
          label={
            favorite
              ? t('investment.study.unstar', 'Remove {{name}} from favorites', { name })
              : t('investment.study.star', 'Add {{name}} to favorites', { name })
          }
          pressed={favorite}
          disabled={busy}
          onClick={() => {
            savePrefs({
              favorites: favorite ? favorites.filter((s) => s !== type) : [...favorites, type]
            })
            input.current?.focus()
          }}
        >
          <Star className={favorite ? 'size-3.5 fill-current text-foreground' : 'size-3.5'} />
        </StudyAction>
        <CommandItem
          className="min-w-0 flex-1"
          value={type}
          selection="palette"
          keywords={[name, spec.name, ...(spec.aliases ?? [])]}
          disabled={!!unavailable || busy || limit}
          onSelect={() => add(spec)}
        >
          <span className="min-w-0 flex-1 truncate">{name}</span>
          <span className="font-mono text-2xs text-muted-foreground">
            {type.replaceAll('_', ' ')}
          </span>
          <span className="max-w-48 truncate text-right text-xs text-muted-foreground sm:min-w-20">
            {unavailable ??
              (spec.overlay
                ? t('investment.study.overlay', 'Overlay')
                : t('investment.study.newPane', 'New pane'))}
          </span>
          {!unavailable && !limit && <Plus className="size-3.5" />}
        </CommandItem>
      </div>
    )
  }
  function attachedItem(study: StudyInstance) {
    const name = studyName(t, instanceSpec(study))
    const unavailable = studyUnavailable(t, study, coverage)
    return (
      <CommandItem
        key={study.id}
        value={study.id}
        keywords={[name, studySummary(study), study.origin.type]}
        selection="palette"
        onSelect={() => edit(study)}
      >
        {(!studyVisible(study, state.tf) || !hasVisiblePlots(study)) && (
          <EyeOff className="size-3.5" />
        )}
        <span className="min-w-0 flex-1 truncate">{studySummary(study)}</span>
        {study.author === 'agent' && <AgentBadge />}
        <span className="max-w-64 truncate text-xs text-muted-foreground">
          {unavailable ?? name}
        </span>
        <SlidersHorizontal className="size-3.5" />
      </CommandItem>
    )
  }
  function templateItem(item: ChartTemplate) {
    return (
      <CommandItem
        key={item.name}
        value={item.name}
        selection="palette"
        keywords={item.studies.map(studySummary)}
        onSelect={() =>
          setTemplate({ action: 'template-apply', item, layoutRevision, templateVersion })
        }
      >
        <Layers className="size-4" />
        <span className="min-w-0 flex-1 truncate">{item.name}</span>
        {item.author === 'agent' && <AgentBadge />}
        <span className="max-w-56 truncate text-xs text-muted-foreground">
          {item.studies
            .map((s) => (s.origin.kind === 'script' ? s.origin.manifest.name : s.origin.type))
            .join(' · ') || t('investment.study.noIndicators', 'No indicators')}
        </span>
        <StudyAction
          label={t('investment.study.deleteTemplate', 'Delete template “{{name}}”', {
            name: item.name
          })}
          onClick={() =>
            setTemplate({ action: 'template-delete', item, layoutRevision, templateVersion })
          }
        >
          <Trash2 className="size-3.5" />
        </StudyAction>
      </CommandItem>
    )
  }
  return (
    <CommandDialog
      open
      onOpenChange={(open) => !open && !busy && close()}
      title={title}
      description={search}
      contentClassName="top-[12%] max-w-[min(38rem,94vw)]"
      commandProps={{ loop: true, className: '[&_[cmdk-item]]:min-h-9 [&_[cmdk-item]]:py-1.5' }}
    >
      <CommandInput
        ref={input}
        value={query}
        onValueChange={setQuery}
        aria-label={search}
        placeholder={search}
        disabled={busy}
      />
      <div className="flex flex-wrap gap-1 border-b p-2" onKeyDown={(e) => e.stopPropagation()}>
        {tabs.map(([value, label]) => (
          <Button
            type="button"
            key={value}
            size="toolbar"
            variant={tab === value ? 'secondary' : 'ghost'}
            disabled={busy}
            aria-pressed={tab === value}
            onClick={() => {
              setError('')
              setQuery('')
              setTab(value)
              if (value === 'scripts' || value === 'history') {
                setBusy(true)
                run(
                  value === 'history' ? { action: 'script-history' } : { action: 'script-list' },
                  ({ script }) => {
                    setScripts(script?.scripts ?? [])
                    setHistory(script?.history ?? [])
                    setBusy(false)
                    input.current?.focus()
                  },
                  (message) => {
                    setBusy(false)
                    setError(message)
                  }
                )
              }
              input.current?.focus()
            }}
          >
            {label}
            {value === 'attached' && (
              <span className="text-muted-foreground">{attached.length}</span>
            )}
          </Button>
        ))}
      </div>
      <CommandList className="mx-1 max-h-[min(26rem,45dvh)]" label={title}>
        <CommandEmpty>
          {tab === 'history' && !history.length && !busy
            ? t('investment.script.noHistory', 'Replaced and deleted scripts will appear here.')
            : (tab === 'scripts' && !scripts.length) || (tab === 'history' && busy)
              ? busy
                ? t('investment.script.loading', 'Loading scripts…')
                : t('investment.script.empty', 'Write a Chart Script to create a custom indicator.')
              : tab === 'favorites' && favorites.length === 0
                ? t('investment.study.noFavorites', 'Star an indicator in Built-in to see it here.')
                : tab === 'attached' && !attached.length
                  ? t('investment.study.noIndicators', 'No indicators')
                  : tab === 'templates' && !templates.length
                    ? t(
                        'investment.study.noTemplates',
                        'Save the indicators on this chart as a template.'
                      )
                    : t('investment.study.noResults', 'No matches')}
        </CommandEmpty>
        {tab === 'history' || tab === 'scripts' ? (
          <ChartScriptLibrary
            history={tab === 'history' ? history : undefined}
            items={scripts}
            busy={busy}
            setBusy={setBusy}
            run={run}
            edit={editScript}
            close={close}
            limit={limit}
            layoutRevision={layoutRevision}
            fail={setError}
            remove={(slug) => setScripts((items) => items.filter((item) => item.slug !== slug))}
          />
        ) : tab === 'templates' ? (
          templates.map(templateItem)
        ) : tab === 'attached' ? (
          attached.map(attachedItem)
        ) : tab === 'favorites' ? (
          <CommandGroup>
            {catalog.filter((s) => favorites.includes(s.type)).map(catalogItem)}
          </CommandGroup>
        ) : (
          groups.map(([category, heading]) => (
            <CommandGroup key={category} heading={heading}>
              {catalog.filter((s) => s.category === category).map(catalogItem)}
            </CommandGroup>
          ))
        )}
      </CommandList>
      {tab === 'scripts' && (
        <div
          className="flex items-center justify-end border-t p-2"
          onKeyDown={(e) => e.stopPropagation()}
        >
          <Button size="toolbar" variant="outline" disabled={busy} onClick={() => editScript({})}>
            <Code2 />
            {t('investment.script.new', 'New Chart Script')}
          </Button>
        </div>
      )}
      {tab === 'templates' && (
        <div
          className="flex flex-wrap items-center justify-end gap-2 border-t p-2"
          onKeyDown={(e) => e.stopPropagation()}
        >
          {legacy && (
            <Button
              size="toolbar"
              variant="ghost"
              onClick={() =>
                setTemplate({ action: 'template-save', legacyStudies: legacy, layoutRevision })
              }
            >
              <Import />
              {t('investment.study.importPreset', 'Import saved preset')}
            </Button>
          )}
          <Button
            size="toolbar"
            variant="outline"
            onClick={() => setTemplate({ action: 'template-save', layoutRevision })}
          >
            <BookmarkPlus />
            {t('investment.study.saveTemplate', 'Save template')}
          </Button>
        </div>
      )}
      {(error || (limit && (tab === 'all' || tab === 'favorites' || tab === 'scripts'))) && (
        <p role="alert" className="border-t px-3 py-2 text-xs text-destructive">
          {error ||
            t(
              'investment.study.limit',
              'Remove an indicator before adding another. This chart has 24 indicators.'
            )}
        </p>
      )}
    </CommandDialog>
  )
}
