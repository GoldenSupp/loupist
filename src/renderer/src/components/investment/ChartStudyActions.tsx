import type { ReactNode } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import { Badge } from '../ui/badge'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'

export function AgentBadge() {
  const t = useTranslate()
  return (
    <Badge variant="compactMuted" className="h-4 px-1.5 text-3xs">
      {t('investment.study.agent', 'Agent')}
    </Badge>
  )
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
