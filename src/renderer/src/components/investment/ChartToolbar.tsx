import {
  ChartCandlestick,
  ChartLine,
  ChartNoAxesCombined,
  ChevronDown,
  PanelRight,
  Table2
} from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { type ChartCoverage, supports, type ChartView } from '../../../../shared/chart'
import { intervals, type Timeframe } from '../../../../shared/rpc-contract/chart-params'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '../ui/dropdown-menu'
import { ShortcutKeyCombo } from '../ui/ShortcutKeyCombo'

export function ChartToolbar({
  data,
  coverage,
  pinned,
  line,
  table,
  agents,
  dataWindow,
  setAgents,
  setView,
  setTimeframe,
  openPicker,
  toggleData
}: {
  data: ChartView
  coverage: ChartCoverage
  pinned: boolean
  line: boolean
  table: boolean
  agents: boolean
  dataWindow: boolean
  setAgents: (enabled: boolean) => void
  setView: (view: 'candles' | 'line' | 'prices') => void
  setTimeframe: (tf: Timeframe) => void
  openPicker: () => void
  toggleData: () => void
}) {
  const t = useTranslate()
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
      <div className="hidden items-center @5xl:flex">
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
          <Button size="toolbar" variant="outline" className="@5xl:hidden" disabled={pinned}>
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
      {!pinned && (
        <Button
          size="toolbar"
          variant="ghost"
          disabled={table || !data.bars.length}
          aria-keyshortcuts="/"
          onClick={openPicker}
        >
          <ChartNoAxesCombined />
          {t('investment.chart.indicators', 'Indicators')}
          <ShortcutKeyCombo size="compact" keys={['/']} />
        </Button>
      )}
      <Button
        size="toolbar"
        variant={dataWindow ? 'secondary' : 'ghost'}
        aria-pressed={dataWindow}
        disabled={table || !data.bars.length}
        onClick={toggleData}
      >
        <PanelRight />
        {t('investment.study.data', 'Data window')}
      </Button>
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
