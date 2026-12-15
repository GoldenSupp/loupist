import { memo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import {
  ArrowRight,
  Minus,
  MousePointer2,
  MoveUpRight,
  RectangleHorizontal,
  ScanLine,
  Trash2,
  Type,
  Undo2
} from 'lucide-react'

import type { Tool } from './ChartCanvas'
import type { ChartCommand } from '../../../../shared/rpc-contract/chart-params'
import { Button } from '../ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
export const ChartTools = memo(function ChartTools({
  tool,
  setTool,
  run
}: {
  tool: Tool
  setTool: (t: Tool) => void
  run: (c: ChartCommand) => void
}) {
  const t = useTranslate()
  const tools = [
    ['pan', t('investment.chart.pan', 'Pan and zoom'), MousePointer2],
    ['select', t('investment.chart.select', 'Select range'), ScanLine],
    ['trend', t('investment.chart.trend', 'Trendline'), MoveUpRight],
    ['level', t('investment.chart.level', 'Horizontal level'), Minus],
    ['ray', t('investment.chart.ray', 'Horizontal ray'), ArrowRight],
    ['zone', t('investment.chart.zone', 'Price zone'), RectangleHorizontal],
    ['text', t('investment.chart.text', 'Text callout'), Type],
    ['undo', t('investment.chart.undo', 'Undo drawing'), Undo2],
    ['clear', t('investment.chart.clear', 'Clear my drawings'), Trash2]
  ] as const

  return (
    <div className="flex shrink-0 flex-col gap-1 overflow-y-auto border-r p-1 scrollbar-sleek">
      {tools.map(([id, label, Icon]) => (
        <Tooltip key={id}>
          <TooltipTrigger asChild>
            <Button
              size="icon-toolbar"
              variant={tool === id ? 'secondary' : 'ghost'}
              aria-label={label}
              aria-pressed={tool === id}
              onClick={() => {
                if (id === 'undo' || id === 'clear') {
                  run({ action: id })
                } else {
                  setTool(tool === id ? 'pan' : id)
                }
              }}
            >
              <Icon className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">{label}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  )
})
