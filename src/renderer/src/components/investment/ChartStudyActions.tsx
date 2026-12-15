import type { ReactNode } from 'react'
import { ArrowDownToLine, ArrowUpToLine, PanelLeft } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { ChartLayout } from '../../../../shared/rpc-contract/chart-params'
import { Button } from '../ui/button'
import { Badge } from '../ui/badge'
import { DropdownMenuItem } from '../ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { paneHeight } from './chart-panes'

export function PaneActions({
  id,
  layout,
  canResize,
  changeLayout
}: {
  id: string
  layout: ChartLayout
  canResize: boolean
  changeLayout: (patch: ChartLayout) => void
}) {
  const t = useTranslate()
  const left = layout.leftAxis === id
  const saved = layout.panes?.find((p) => p.id === id)
  const height = paneHeight(saved?.height)
  function resize(delta: number) {
    changeLayout({
      panes: [
        ...(layout.panes ?? []).filter((p) => p.id !== id),
        { id, height: paneHeight(height + delta) }
      ]
    })
  }
  return (
    <>
      <DropdownMenuItem
        onSelect={() => changeLayout({ leftAxis: left ? undefined : id, maximized: undefined })}
      >
        <PanelLeft />
        {left
          ? t('investment.chart.separate', 'Move to separate pane')
          : t('investment.chart.useLeft', 'Show on left price-chart axis')}
      </DropdownMenuItem>
      {canResize && !left && !saved?.collapsed && (
        <>
          <DropdownMenuItem
            disabled={height === paneHeight(height + 32)}
            onSelect={() => resize(32)}
          >
            <ArrowUpToLine />
            {t('investment.chart.increaseHeight', 'Increase pane height')}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={height === paneHeight(height - 32)}
            onSelect={() => resize(-32)}
          >
            <ArrowDownToLine />
            {t('investment.chart.decreaseHeight', 'Decrease pane height')}
          </DropdownMenuItem>
        </>
      )}
    </>
  )
}

export function AgentBadge() {
  const t = useTranslate()
  return <Badge variant="compactMuted">{t('investment.study.agent', 'Agent')}</Badge>
}

export function StudyAction({
  label,
  children,
  disabled,
  onClick,
  pressed
}: {
  label: string
  children: ReactNode
  disabled?: boolean
  onClick: () => void
  pressed?: boolean
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost-muted-inset"
          aria-label={label}
          aria-pressed={pressed}
          disabled={disabled}
          onClick={(event) => {
            event.stopPropagation()
            onClick()
          }}
          onKeyDown={(event) => event.stopPropagation()}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
