import { ChevronRight } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'

export function ExternalSources() {
  const t = useTranslate()
  return (
    <Collapsible asChild>
      <div className="border-t pt-3">
        <CollapsibleTrigger asChild>
          <Button variant="ghost-inset" size="sm" className="group">
            <ChevronRight className="size-3.5 group-data-[state=open]:rotate-90" />
            {t('investment.external', 'Obsidian and other sources')}
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent asChild>
          <div className="space-y-2 p-3 text-settings-detail text-muted-foreground">
            <p>
              {t(
                'investment.obsidianUnavailable',
                'Investment setup cannot discover vaults or check MCP access yet.'
              )}
            </p>
            <p>
              {t(
                'investment.approval',
                'Connecting requires separate approval for the selected location. Creating a note requires a new confirmation showing the destination and full content.'
              )}
            </p>
            <p>
              {t(
                'investment.otherUnavailable',
                'Other external sources and data import are unavailable.'
              )}
            </p>
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  )
}
