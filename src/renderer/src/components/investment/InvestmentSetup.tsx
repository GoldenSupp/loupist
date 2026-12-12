import { useRef, useState } from 'react'
import { ChevronRight, MessagesSquare, PencilLine } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import { ExternalSources } from './ExternalSources'
import { Badge } from '../ui/badge'
import { knowledgeViews } from './investment-state'
import type { InvestmentModel } from './investment-context'
import { viewLabels } from './investment-labels'
import { SessionChoices } from './SessionChoices'
import { DesignEditor, summary } from './DesignEditor'
type SetupProps = React.PropsWithChildren<{ model: InvestmentModel }>

export function InvestmentSetup({ model, children }: SetupProps) {
  const t = useTranslate()
  const { workspace, actions, current, history, sessions } = model
  const selected = workspace.selected
  const draft = workspace.drafts.get(selected)
  const available = selected === null || sessions.some((session) => session.id === selected)
  const [picking, setPicking] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const begin = (id: string | null) => {
    if (id !== null && !model.canUseSession(id)) {
      return
    }
    setPicking(false)
    actions.begin(id)
  }
  if (workspace.editing && draft && available) {
    return <DesignEditor key={JSON.stringify(selected)} model={model} draft={draft} />
  }
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-medium">{summary(t, current)}</h2>
          {current && (
            <Badge variant="compactOutline">v{model.registered?.revision || history.length}</Badge>
          )}
        </div>
        <p className="text-settings-detail text-muted-foreground">
          {t(
            'investment.optional',
            'Choose what you want to revisit. You can use chat, watchlists and portfolio drafts without setting up knowledge views.'
          )}
        </p>
      </div>
      {model.registered?.revision ? (
        <p className="text-settings-detail text-muted-foreground">
          {t(
            'investment.registrationPriority',
            'Private view settings control the sidebar. Direct and guided designs only change criteria in this window.'
          )}
        </p>
      ) : null}
      {current &&
        knowledgeViews.map(
          (view) =>
            current[view].enabled && (
              <div key={view}>
                <Button
                  size="inline"
                  variant="link-quiet"
                  onClick={() => model.open(view, viewLabels(t)[view])}
                >
                  {view === 'custom'
                    ? current.customName || viewLabels(t).custom
                    : viewLabels(t)[view]}
                  <ChevronRight />
                </Button>
                <p className="whitespace-pre-wrap">{current[view].text}</p>
              </div>
            )
        )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          ref={trigger}
          aria-expanded={picking}
          onClick={() => setPicking(!picking)}
        >
          <MessagesSquare />
          {t('investment.guided', 'Design with an agent')}
        </Button>
        <Button size="sm" variant="outline" onClick={() => begin(null)}>
          <PencilLine />
          {workspace.drafts.has(null)
            ? t('investment.resumeDirect', 'Resume direct edits')
            : t('investment.direct', 'Configure directly')}
        </Button>
      </div>
      {picking && (
        <SessionChoices
          sessions={sessions}
          choose={begin}
          cancel={() => {
            setPicking(false)
            trigger.current?.focus()
          }}
        />
      )}
      {!picking &&
        sessions
          .filter((session) => workspace.drafts.has(session.id))
          .map((session) => (
            <Button
              key={session.id}
              variant="ghost-inset"
              className="w-full justify-start"
              size="sm"
              onClick={() => begin(session.id)}
            >
              {t('investment.resume', 'Resume design')}{' '}
              <span className="truncate">{session.label}</span>
            </Button>
          ))}
      {!available && draft && (
        <p role="status">
          {t(
            'investment.closedSession',
            'Reopen the original conversation to continue this draft.'
          )}
        </p>
      )}
      {!picking && children}
      <ExternalSources />
    </div>
  )
}
