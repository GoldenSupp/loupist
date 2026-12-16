import React from 'react'
import { Clock } from 'lucide-react'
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
    <section data-automations-templates="" className="@container space-y-4">
      <div className="space-y-1">
        <h3 className="text-base font-semibold text-foreground">
          {t('investment.programs.native', 'Agent automations')}
        </h3>
        <p className="text-sm text-muted-foreground">
          {t(
            'investment.automations.templatesSubtitle',
            'Choose a template to schedule recurring research briefs or monitoring.'
          )}
        </p>
      </div>
      <div className="grid grid-cols-1 gap-3 @2xl:grid-cols-2 @[76rem]:grid-cols-4">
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
              className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-4 text-left text-card-foreground shadow-xs transition-colors hover:border-ring/50 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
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
              <div className="mt-4 text-sm font-semibold text-foreground">{template.label}</div>
              <div className="mt-1 max-w-prose text-xs leading-relaxed text-muted-foreground">
                {template.description}
              </div>
            </button>
          )
        })}
      </div>
    </section>
  )
}
