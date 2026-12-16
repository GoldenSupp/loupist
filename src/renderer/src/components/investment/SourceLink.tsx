import { createContext, useContext, type ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { openOwnedHttpLink, openSystemHttpLink } from '@/lib/browser/navigation/http-link-routing'
import { isPublicSourceUrl } from '../../../../shared/loupist/public-source-url'
import { Button } from '../ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'

export const SourceWorkspace = createContext<string | null>(null)

export function SourceLink({
  url,
  children,
  className
}: {
  url: string
  children?: ReactNode
  className?: string
}) {
  const workspace = useContext(SourceWorkspace)
  const t = useTranslate()
  if (!workspace || !isPublicSourceUrl(url)) {
    return null
  }
  const external = t('investment.knowledgeHub.external', 'Open in external browser')
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1">
      <Button
        variant="link"
        size="inlineText"
        className={className}
        aria-label={url}
        onClick={() =>
          openOwnedHttpLink(url, {
            worktreeId: workspace,
            sourceOwner: { kind: 'local' },
            forceInApp: true,
            linkContext: { linkIntent: null, foreground: true }
          })
        }
      >
        <bdi className="truncate">{children ?? new URL(url).hostname}</bdi>
      </Button>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={external}
            onClick={() => void openSystemHttpLink(url)}
          >
            <ExternalLink className="size-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {external}
        </TooltipContent>
      </Tooltip>
    </span>
  )
}
