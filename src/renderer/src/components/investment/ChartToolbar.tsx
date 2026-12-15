import {
  Bookmark,
  ChartCandlestick,
  ChartLine,
  ChartNoAxesCombined,
  ChevronDown,
  RotateCcw,
  Table2
} from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import {
  type ChartCoverage,
  supports,
  supportsStudy,
  type ChartView
} from '../../../../shared/chart'
import {
  intervals,
  studies,
  type ChartCommand,
  type Timeframe
} from '../../../../shared/rpc-contract/chart-params'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '../ui/dropdown-menu'
import {
  CHART_PRESETS_KEY,
  DEFAULT_CHART_PRESET_PREFS,
  useInvestmentViewPrefs
} from './investment-view-prefs'

export function ChartToolbar({
  data,
  coverage,
  pinned,
  line,
  table,
  agents,
  setAgents,
  setView,
  setTimeframe,
  run
}: {
  data: ChartView
  coverage: ChartCoverage
  pinned: boolean
  line: boolean
  table: boolean
  agents: boolean
  setAgents: (enabled: boolean) => void
  setView: (view: 'candles' | 'line' | 'prices') => void
  setTimeframe: (tf: Timeframe) => void
  run: (c: ChartCommand) => void
}) {
  const t = useTranslate()
  const [presetPrefs, setPresetPrefs] = useInvestmentViewPrefs(
    CHART_PRESETS_KEY,
    DEFAULT_CHART_PRESET_PREFS
  )
  function applyPreset(saved: readonly string[]) {
    for (const study of studies) {
      const want = saved.includes(study) && supportsStudy(study, coverage)
      if (data.studies.includes(study) !== want) {
        run({ action: 'indicator', study, enabled: want })
      }
    }
  }
  const disabled = (value: Timeframe) =>
    pinned || (!data.sample && !supports(data.resolution, value))
  const modes = [
    ['candles', t('investment.chart.candleView', 'Candles'), ChartCandlestick],
    ['line', t('investment.chart.lineView', 'Line'), ChartLine],
    ['prices', t('investment.chart.prices', 'Prices'), Table2]
  ] as const
  const mode = table ? 'prices' : line ? 'line' : 'candles'
  return (
    <div className="flex flex-wrap items-center gap-1 border-b px-2 py-1">
      <div className="hidden items-center @4xl:flex">
        {intervals.map((value) => (
          <Button
            key={value}
            size="toolbar"
            variant={data.tf === value ? 'secondary' : 'ghost'}
            disabled={disabled(value)}
            aria-pressed={data.tf === value}
            onClick={() => setTimeframe(value)}
          >
            {value}
          </Button>
        ))}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="toolbar" variant="outline" className="@4xl:hidden" disabled={pinned}>
            {data.tf} <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuRadioGroup value={data.tf}>
            {intervals.map((value) => (
              <DropdownMenuRadioItem
                key={value}
                value={value}
                disabled={disabled(value)}
                onSelect={() => setTimeframe(value)}
              >
                {value}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {modes.map(([id, label, Icon]) =>
        id === 'candles' && !coverage.candles ? null : (
          <Button
            key={id}
            size="toolbar"
            variant={mode === id ? 'secondary' : 'ghost'}
            aria-pressed={mode === id}
            disabled={!data.bars.length}
            onClick={() => setView(id)}
          >
            <Icon />
            {label}
          </Button>
        )
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="toolbar" variant="ghost" disabled={pinned || table || !data.bars.length}>
            <ChartNoAxesCombined />
            {t('investment.chart.indicators', 'Indicators')}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {studies.map((study) => (
            <DropdownMenuCheckboxItem
              key={study}
              checked={supportsStudy(study, coverage) && data.studies.includes(study)}
              disabled={!supportsStudy(study, coverage)}
              onCheckedChange={(enabled) => run({ action: 'indicator', study, enabled })}
            >
              {study}
            </DropdownMenuCheckboxItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setPresetPrefs({ savedStudies: [...data.studies] })}>
            <Bookmark className="size-3.5" />
            {t('investment.chart.savePreset', 'Save current as preset')}
          </DropdownMenuItem>
          {presetPrefs.savedStudies ? (
            <>
              <DropdownMenuItem onSelect={() => applyPreset(presetPrefs.savedStudies ?? [])}>
                <ChartNoAxesCombined className="size-3.5" />
                {t('investment.chart.applyPreset', 'Apply preset ({{count}})', {
                  count: presetPrefs.savedStudies.length
                })}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setPresetPrefs({ savedStudies: null })}>
                <RotateCcw className="size-3.5" />
                {t('investment.chart.clearPreset', 'Clear saved preset')}
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        size="toolbar"
        variant={agents ? 'secondary' : 'ghost'}
        aria-pressed={agents}
        disabled={table || !data.bars.length}
        onClick={() => setAgents(!agents)}
      >
        {t('investment.chart.agents', 'Agents')} ·{' '}
        {data.drawings.filter((d) => d.author === 'agent').length}
      </Button>
    </div>
  )
}
