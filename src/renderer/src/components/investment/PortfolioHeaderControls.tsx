import { useState } from 'react'
import { Plus, Settings2 } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { Button } from '../ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'

export type PortfolioRoute = 'record' | 'connect' | null

export function PortfolioHeaderControls({
  route,
  showCreate = true,
  onOpenCreate,
  onSelectRoute,
  onCancelRoute
}: {
  route: PortfolioRoute
  showCreate?: boolean
  onOpenCreate?: () => void
  onSelectRoute: (next: PortfolioRoute) => void
  onCancelRoute: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const openAutomationsPage = useAppStore((s) => s.openAutomationsPage)
  const [addOpen, setAddOpen] = useState(false)

  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-base font-semibold tracking-tight text-foreground">
          {t('investment.portfolioHeading', 'Portfolio')}
        </h1>
      </div>

      <div className="flex items-center gap-1.5">
        {route ? (
          <Button type="button" size="sm" variant="ghost" onClick={onCancelRoute}>
            {t('investment.close', 'Close')}
          </Button>
        ) : (
          <>
            {showCreate && onOpenCreate ? (
              <Button
                type="button"
                size="sm"
                variant="default"
                data-portfolio-create-trigger="true"
                onClick={onOpenCreate}
              >
                <Plus className="size-3.5" />
                {t('investment.portfolioView.newPortfolio', 'New portfolio')}
              </Button>
            ) : null}
            <Popover open={addOpen} onOpenChange={setAddOpen}>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant={showCreate && onOpenCreate ? 'outline' : 'default'}
                >
                  <Plus className="size-3.5" />
                  {t('investment.addAction', 'Add')}
                </Button>
              </PopoverTrigger>
              <PopoverContent tone="panel" align="end" className="w-60">
                <div className="space-y-1 p-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setAddOpen(false)
                      onSelectRoute('record')
                    }}
                    className="flex w-full items-center rounded-sm px-2.5 py-1.5 text-left text-foreground hover:bg-accent"
                  >
                    {t('investment.record', 'Describe holdings in chat')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAddOpen(false)
                      onSelectRoute('connect')
                    }}
                    className="flex w-full items-center rounded-sm px-2.5 py-1.5 text-left text-foreground hover:bg-accent"
                  >
                    {t('investment.connect', 'Connect MCP / CSV / Script')}
                  </button>
                </div>
              </PopoverContent>
            </Popover>
          </>
        )}

        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label={t('investment.viewOptions', 'View options')}
            >
              <Settings2 className="size-3.5" />
            </Button>
          </PopoverTrigger>
          <PopoverContent tone="panel" align="end" className="w-72">
            <div className="space-y-3 p-3 text-xs">
              <div className="space-y-1.5">
                <p className="text-2xs text-muted-foreground">
                  {t(
                    'investment.portfolioView.connectGuide',
                    'Import holdings via chat, CSV, or a read-only MCP connection.'
                  )}
                </p>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="w-full justify-start"
                  onClick={() => onSelectRoute('connect')}
                >
                  {t('investment.askToConnect', 'Ask AI to connect')}
                </Button>
              </div>
              <div className="border-t border-border pt-2">
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  className="w-full justify-start"
                  onClick={() => openAutomationsPage()}
                >
                  {t('investment.alertRule.manage', 'Open Automations')}
                </Button>
              </div>
            </div>
          </PopoverContent>
        </Popover>
      </div>
    </header>
  )
}
