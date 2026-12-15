import type { AutomationSchedulePreset } from '../../../../../shared/automations/automation-definition'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import type { AutomationScheduleDescriptor } from '../../../../../shared/automations/scheduling/automation-schedules'
import { translate } from '@/i18n/i18n'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import type { Translate } from '@/i18n/use-translate'
import { formatUiAutomationScheduleDescriptor } from '../details/automation-schedule-label'

export type AutomationTemplate = {
  id: string
  category: string
  label: string
  description: string
  name: string
  prompt: string
  preset: AutomationSchedulePreset
  time?: string
  dayOfWeek?: string
  agentId?: TuiAgent
  missedRunGraceMinutes?: string
}

export const getAutomationTemplates = createLocalizedCatalog((): AutomationTemplate[] => [
  {
    id: 'watchlist-brief-weekday',
    category: translate('investment.automations.templates.watchlistBrief.category', 'Watchlist'),
    label: translate(
      'investment.automations.templates.watchlistBrief.label',
      'Weekday watchlist brief'
    ),
    description: translate(
      'investment.automations.templates.watchlistBrief.description',
      'Summarize overnight price moves, news, and upcoming events across your watchlist.'
    ),
    name: translate(
      'investment.automations.templates.watchlistBrief.name',
      'Weekday watchlist brief'
    ),
    prompt: translate(
      'investment.automations.templates.watchlistBrief.prompt',
      'Review the assets on this workspace watchlist. Summarize notable price moves, recent news, and upcoming catalysts or scheduled events, citing sources. Flag items that need follow-up without prescribing trades.'
    ),
    preset: 'weekdays',
    time: '08:30',
    missedRunGraceMinutes: '720'
  },
  {
    id: 'filings-monitor-daily',
    category: translate(
      'investment.automations.templates.filingsMonitor.category',
      'Filings & earnings'
    ),
    label: translate(
      'investment.automations.templates.filingsMonitor.label',
      'Daily earnings & filing monitor'
    ),
    description: translate(
      'investment.automations.templates.filingsMonitor.description',
      'Check for new disclosures, earnings releases, and guidance updates on tracked companies.'
    ),
    name: translate(
      'investment.automations.templates.filingsMonitor.name',
      'Daily earnings & filing monitor'
    ),
    prompt: translate(
      'investment.automations.templates.filingsMonitor.prompt',
      'Check tracked companies in this workspace for new regulatory filings, earnings releases, or guidance updates. Extract key reported figures and dates with primary-source citations, and list open questions to review.'
    ),
    preset: 'daily',
    time: '17:30',
    missedRunGraceMinutes: '180'
  },
  {
    id: 'world-update-weekly',
    category: translate('investment.automations.templates.worldUpdate.category', 'World & Lens'),
    label: translate(
      'investment.automations.templates.worldUpdate.label',
      'Weekly World & supply-chain check'
    ),
    description: translate(
      'investment.automations.templates.worldUpdate.description',
      'Review tracked entities, supply-chain links, and Lens falsifiers for new evidence.'
    ),
    name: translate(
      'investment.automations.templates.worldUpdate.name',
      'Weekly World & supply-chain check'
    ),
    prompt: translate(
      'investment.automations.templates.worldUpdate.prompt',
      'Review entities, supply-chain relationships, and active Lens falsifiers in World. Identify newly reported developments or contradictions with cited evidence, and note updates to propose for review.'
    ),
    preset: 'weekly',
    time: '09:00',
    dayOfWeek: '1',
    missedRunGraceMinutes: '1440'
  },
  {
    id: 'portfolio-check-weekly',
    category: translate('investment.automations.templates.portfolioCheck.category', 'Portfolio'),
    label: translate(
      'investment.automations.templates.portfolioCheck.label',
      'Weekly portfolio check'
    ),
    description: translate(
      'investment.automations.templates.portfolioCheck.description',
      'Summarize current positions, concentration shifts, and unreviewed changes across portfolios.'
    ),
    name: translate(
      'investment.automations.templates.portfolioCheck.name',
      'Weekly portfolio check'
    ),
    prompt: translate(
      'investment.automations.templates.portfolioCheck.prompt',
      'Review recorded portfolios in this workspace. Summarize current positions, notable weight or valuation shifts, cash balances, and any pending updates awaiting review. Report facts only without recommending trades.'
    ),
    preset: 'weekly',
    time: '18:00',
    dayOfWeek: '5',
    missedRunGraceMinutes: '1440'
  }
])

function parseTemplateTime(time: string | undefined): { hour: number; minute: number } | null {
  if (!time) {
    return null
  }
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim())
  if (!match) {
    return null
  }
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (
    !Number.isInteger(hour) ||
    hour < 0 ||
    hour > 23 ||
    !Number.isInteger(minute) ||
    minute < 0 ||
    minute > 59
  ) {
    return null
  }
  return { hour, minute }
}

/** Formats a template's starter schedule using the same localized wording as saved automations. */
export function formatAutomationTemplateSchedule(
  template: AutomationTemplate,
  t: Translate = translate,
  intlLocale?: string
): string | null {
  const parsed = parseTemplateTime(template.time)
  if (!parsed) {
    return null
  }
  let descriptor: AutomationScheduleDescriptor
  if (template.preset === 'hourly') {
    descriptor = { kind: 'hourly', minute: parsed.minute }
  } else if (template.preset === 'daily') {
    descriptor = { kind: 'daily', hour: parsed.hour, minute: parsed.minute }
  } else if (template.preset === 'weekdays') {
    descriptor = { kind: 'weekdays', hour: parsed.hour, minute: parsed.minute }
  } else if (template.preset === 'weekly') {
    const dayOfWeek = Number(template.dayOfWeek ?? '1')
    if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
      return null
    }
    descriptor = { kind: 'weekly', hour: parsed.hour, minute: parsed.minute, dayOfWeek }
  } else {
    return null
  }
  return formatUiAutomationScheduleDescriptor(descriptor, t, intlLocale)
}
