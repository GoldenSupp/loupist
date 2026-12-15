import { memo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import {
  ArrowUpRight,
  CalendarDays,
  Flag,
  GalleryVerticalEnd,
  Magnet,
  Minus,
  MousePointer2,
  MoveDiagonal,
  MoveUpRight,
  Newspaper,
  RectangleHorizontal,
  Redo2,
  Ruler,
  ScanLine,
  Slash,
  TrendingDown,
  TrendingUp,
  Trash2,
  Type,
  Undo2
} from 'lucide-react'

import type { Magnet as MagnetMode, Tool } from './chart-viewport'
import type { ChartCommand } from '../../../../shared/rpc-contract/chart-params'
import { Button } from '../ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuLabel
} from '../ui/dropdown-menu'
import { ShortcutKeyCombo } from '../ui/ShortcutKeyCombo'
import { drawingLabels } from './chart-labels'

export const ChartTools = memo(function ChartTools({
  tool,
  setTool,
  run,
  magnet,
  setMagnet,
  canUndo,
  canRedo,
  canClear,
  layoutRevision
}: {
  tool: Tool
  setTool: (t: Tool) => void
  magnet: MagnetMode
  setMagnet: (value: MagnetMode) => void
  run: (c: ChartCommand) => void
  layoutRevision: number
  canUndo?: boolean
  canRedo?: boolean
  canClear: boolean
}) {
  const t = useTranslate()
  const labels = drawingLabels(t)
  const tools = [
    ['pan', t('investment.chart.pan', 'Pan and zoom'), MousePointer2],
    ['select', t('investment.chart.select', 'Select range'), ScanLine],
    ['trend', labels.trend, MoveUpRight],
    ['ray', labels.ray, ArrowUpRight],
    ['extended', labels.extended, MoveDiagonal],
    ['level', labels.level, Minus],
    ['vertical', labels.vertical, Minus],
    ['channel', labels.channel, Slash],
    ['fib', labels.fib, GalleryVerticalEnd],
    ['ruler', labels.ruler, Ruler],
    ['zone', labels.zone, RectangleHorizontal],
    ['text', labels.text, Type]
  ] as const
  const markers = [
    ['buy', TrendingUp],
    ['sell', TrendingDown],
    ['earnings', CalendarDays],
    ['news', Newspaper]
  ] as const
  const modes = [
    ['normal', t('investment.chart.magnetOff', 'Off')],
    ['weak_magnet', t('investment.chart.weak', 'Weak')],
    ['strong_magnet', t('investment.chart.strong', 'Strong')]
  ] as const
  const magnetLabel = t('investment.chart.magnet', 'OHLC magnet')
  const research = t('investment.chart.markers', 'Research markers')
  const actions = [
    ['undo', t('investment.chart.undo', 'Undo drawing'), Undo2, canUndo],
    ['redo', t('investment.chart.redo', 'Redo drawing'), Redo2, canRedo],
    ['clear', t('investment.chart.clear', 'Clear my drawings'), Trash2, canClear]
  ] as const
  return (
    <div className="flex shrink-0 flex-col gap-0.5 overflow-y-auto border-r p-1 scrollbar-sleek">
      {tools.map(([id, label, Icon]) => (
        <Tooltip key={id}>
          <TooltipTrigger asChild>
            <Button
              size="icon-toolbar"
              variant={tool === id ? 'secondary' : 'ghost'}
              aria-label={label}
              aria-pressed={tool === id}
              onClick={() => setTool(tool === id ? 'pan' : id)}
            >
              <Icon className={id === 'vertical' ? 'rotate-90' : undefined} />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">{label}</TooltipContent>
        </Tooltip>
      ))}
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon-toolbar"
                variant={markers.some(([kind]) => kind === tool) ? 'secondary' : 'ghost'}
                aria-label={research}
              >
                <Flag />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="right">{research}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent side="right" align="start">
          <DropdownMenuLabel>{research}</DropdownMenuLabel>
          {markers.map(([id, Icon]) => (
            <DropdownMenuItem key={id} onSelect={() => setTool(id)}>
              <Icon />
              {labels[id]}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <div className="my-0.5 border-t" />
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon-toolbar"
                variant={magnet === 'normal' ? 'ghost' : 'secondary'}
                aria-label={magnetLabel}
                aria-pressed={magnet !== 'normal'}
              >
                <Magnet />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="right">
            {magnetLabel} · {modes.find(([id]) => id === magnet)?.[1]}
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent side="right" align="start">
          <DropdownMenuLabel>{magnetLabel}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={magnet}>
            {modes.map(([id, label]) => (
              <DropdownMenuRadioItem key={id} value={id} onSelect={() => setMagnet(id)}>
                {label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <div className="flex items-center gap-2 px-2 py-1 text-xs text-muted-foreground">
            <ShortcutKeyCombo
              size="compact"
              keys={[navigator.userAgent.includes('Mac') ? '⌘' : 'Ctrl']}
            />
            {t('investment.chart.tempWeak', 'Hold for weak snapping')}
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
      {actions.map(([action, label, Icon, enabled]) => (
        <Tooltip key={action}>
          <TooltipTrigger asChild>
            <Button
              size="icon-toolbar"
              variant={action === 'clear' ? 'ghost-muted-destructive' : 'ghost'}
              aria-label={label}
              disabled={!enabled}
              onClick={() => {
                setTool('pan')
                run({ action, layoutRevision })
              }}
            >
              <Icon />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">{label}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  )
})
