import React from 'react'
import { Clock, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import {
  formatAutomationTemplateSchedule,
  getAutomationTemplates,
  type AutomationTemplate
} from './automation-templates'
import { preloadAutomationsEditorDialog } from '../LazyAutomationsPageEditorDialog'

type AutomationTemplateEmptyStateProps = {
  onOpenCreate: (template?: AutomationTemplate) => void
}

export function AutomationTemplateEmptyState({
  onOpenCreate
}: AutomationTemplateEmptyStateProps): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const templates = getAutomationTemplates()

  return (
    <section data-automations-templates="" className="@container space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-sm font-semibold text-foreground">
            {t('auto.components.automations.AutomationsPage.d207ab4c25', 'Start from a template')}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t(
              'investment.automations.templatesSubtitle',
              'Schedule recurring research briefs and monitoring with an agent.'
            )}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onPointerEnter={preloadAutomationsEditorDialog}
          onFocus={preloadAutomationsEditorDialog}
          onClick={() => onOpenCreate()}
        >
          <Plus className="size-3.5" />
          {t('auto.components.automations.AutomationsPage.25060635c6', 'Add new')}
        </Button>
      </div>
      <div className="grid grid-cols-1 gap-3 @2xl:grid-cols-2">
        {templates.map((template) => {
          const scheduleLabel = formatAutomationTemplateSchedule(template, t, intlLocale)
          return (
            <button
              key={template.id}
              type="button"
              data-automation-template={template.id}
              onPointerEnter={preloadAutomationsEditorDialog}
              onFocus={preloadAutomationsEditorDialog}
              onClick={() => onOpenCreate(template)}
              className="group flex flex-col rounded-xl border border-border bg-card p-4 text-left text-card-foreground shadow-xs transition-colors hover:border-ring/50 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <div className="flex w-full flex-wrap items-center justify-between gap-2">
                <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {template.category}
                </span>
                {scheduleLabel ? (
                  <span className="inline-flex shrink-0 items-center gap-1 text-2xs tabular-nums text-muted-foreground">
                    <Clock className="size-3 shrink-0" />
                    {scheduleLabel}
                  </span>
                ) : null}
              </div>
              <div className="mt-2 text-sm font-semibold text-foreground">{template.label}</div>
              <div className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {template.description}
              </div>
            </button>
          )
        })}
      </div>
    </section>
  )
}
