import {
  ChevronRight,
  Columns2,
  ListChecks,
  MessagesSquare,
  Wallet,
  Telescope,
  NotebookPen,
  Network,
  SlidersHorizontal
} from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { Button } from '../ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { BOTS_GROUP_KEY } from '../../../../shared/sidebar-list/sections/group-keys'
import { useInvestment, useInvestmentContext, type Context } from './investment-context'
import { knowledgeViews, viewEntity, workspaceKey, type InvestmentView } from './investment-state'
import { viewLabels } from './investment-labels'

const icons = {
  setup: SlidersHorizontal,
  watch: ListChecks,
  portfolio: Wallet,
  world: Network,
  lens: Telescope,
  custom: NotebookPen
}

type Props = { kind: Context['kind']; onOpen: () => void }

export default function InvestmentSidebar({ kind, onOpen }: Props) {
  const scope = useInvestmentContext()
  const hidden = useAppStore((state) => kind === 'bot' && state.collapsedGroups.has(BOTS_GROUP_KEY))
  return !hidden && scope?.kind === kind ? (
    <Section key={workspaceKey(scope)} scope={scope} onOpen={onOpen} />
  ) : null
}

function Section({ scope, onOpen }: { scope: Context; onOpen: () => void }) {
  const t = useTranslate()
  const model = useInvestment(scope)
  const { current, active, sessions, actions, open } = model
  const labels = viewLabels(t)
  const views: InvestmentView[] = [
    'setup',
    'watch',
    'portfolio',
    ...knowledgeViews.filter((view) => current?.[view].enabled)
  ]
  const chat =
    active?.contentType === 'agent-session' &&
    (!active.executionHostId || active.executionHostId === scope.host) &&
    sessions.find((item) => item.id === active.entityId)
  const show = (view: InvestmentView, beside = false) => {
    onOpen()
    open(view, labels[view], beside)
  }
  return (
    <Collapsible asChild>
      <div className="shrink-0 px-2 py-1 text-worktree-sidebar-foreground">
        <CollapsibleTrigger asChild>
          <Button size="toolbar" variant="ghost-inset" className="group w-full justify-start">
            <ChevronRight className="size-3.5 group-data-[state=open]:rotate-90" />
            {t('investment.invest', 'Investing')}{' '}
            <span className="truncate font-normal text-muted-foreground">{scope.title}</span>
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent asChild>
          <div className="worktree-sidebar-scrollbar max-h-52 overflow-y-auto pl-3">
            {chat && (
              <Button
                size="toolbar"
                variant="ghost-inset"
                className="w-full justify-start"
                onClick={() => {
                  if (!model.canUseSession(chat.id)) {
                    return
                  }
                  actions.begin(chat.id)
                  show('setup')
                }}
              >
                <MessagesSquare />
                {t('investment.design', 'Design investment views')}
              </Button>
            )}
            {views.map((view) => {
              const Icon = icons[view]
              const selected =
                active?.contentType === 'investment' && active.entityId === viewEntity(scope, view)
              const title = view === 'custom' ? current?.customName || labels.custom : labels[view]
              const side = t('investment.openBeside', 'Open {{view}} to the side', { view: title })
              return (
                <div className="group flex items-center" key={view}>
                  <Button
                    size="toolbar"
                    variant={selected ? 'secondary' : 'ghost-inset'}
                    className="min-w-0 flex-1 justify-start"
                    aria-current={selected ? 'page' : undefined}
                    onClick={() => show(view)}
                  >
                    <Icon />
                    <span className="truncate">{title}</span>
                  </Button>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost-muted-inset"
                        size="icon-sm"
                        aria-label={side}

                        onClick={() => show(view, true)}
                      >
                        <Columns2 className="size-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top" sideOffset={4}>
                      {side}
                    </TooltipContent>
                  </Tooltip>
                </div>
              )
            })}
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  )
}
