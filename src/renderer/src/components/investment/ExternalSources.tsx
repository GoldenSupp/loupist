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
                'investment.sources.setupHint',
                'Connect Obsidian vaults, Neo4j databases, local folders, or custom MCP servers from the Sources tab in Knowledge.'
              )}
            </p>
            <p>
              {t(
                'investment.approval',
                'External writes and folder mounts always require explicit approval before changing files.'
              )}
            </p>
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  )
}
