import type { Translate } from '@/i18n/use-translate'
import type { WorldHit } from '../../../../../shared/loupist/world-query'
import {
  formatAuthorityLabel,
  formatObservationAmount,
  formatObservationPeriod,
  type AuthorityRank
} from './world-authority'

export type ContestedWitnessGroup = {
  key: string
  metricLabel: string
  periodLabel: string
  basisLabel: string
  scopeLabel: string
  witnesses: WorldHit[]
}

/** Deterministic witness order preserving all conflicting sides without dropping weaker claims. */
export function sortWitnesses(a: WorldHit, b: WorldHit): number {
  return (
    b.authorityRank - a.authorityRank ||
    b.recordedAt.localeCompare(a.recordedAt) ||
    a.revisionId.localeCompare(b.revisionId)
  )
}

/** Groups contested observation hits by metric identity while preserving qualitative claims. */
export function buildContestedGroups(hits: readonly WorldHit[]): {
  contestedGroups: ContestedWitnessGroup[]
  contestedStatements: WorldHit[]
} {
  const grouped = new Map<string, ContestedWitnessGroup>()
  const contestedStatements: WorldHit[] = []
  for (const hit of hits) {
    if (!hit.contested) {
      continue
    }
    const obs = hit.observation
    if (!obs) {
      contestedStatements.push(hit)
      continue
    }
    const m = obs.measurement
    const key = JSON.stringify([
      hit.fromId,
      m.metric,
      m.unit,
      m.denomination,
      m.basis,
      m.measurementScope,
      m.startUs,
      m.endUs
    ])
    const existing = grouped.get(key)
    if (existing) {
      existing.witnesses.push(hit)
    } else {
      grouped.set(key, {
        key,
        metricLabel: m.metric,
        periodLabel: formatObservationPeriod(m.startUs, m.endUs),
        basisLabel: m.basis,
        scopeLabel: m.measurementScope,
        witnesses: [hit]
      })
    }
  }
  const contestedGroups = [...grouped.values()].map((group) => ({
    ...group,
    witnesses: [...group.witnesses].sort(sortWitnesses)
  }))
  contestedStatements.sort(sortWitnesses)
  return { contestedGroups, contestedStatements }
}

/** Builds a bounded citation and discrepancy brief suitable for the unsent workspace chat draft. */
export function buildAskAgentDraft(args: {
  title: string
  subtitle: string
  highestRank: AuthorityRank
  contestedGroups: readonly ContestedWitnessGroup[]
  evidenceHits: readonly WorldHit[]
  t: Translate
}): string {
  const { t } = args
  const lines: string[] = [
    `${args.title}${args.subtitle ? ` (${args.subtitle})` : ''}`,
    `${t('investment.worldCanvas.authorityHeading', 'Highest source authority')}: ${formatAuthorityLabel(args.highestRank, t)}`
  ]
  for (const group of args.contestedGroups.slice(0, 2)) {
    const sides = group.witnesses
      .slice(0, 3)
      .map((w) =>
        w.observation
          ? `${formatObservationAmount(w.observation)} (${formatAuthorityLabel(w.authorityRank, t)})`
          : w.excerpt.slice(0, 80)
      )
      .join(' vs ')
    lines.push(
      `${t('investment.worldCanvas.contestedLabel', 'Contested')} · ${group.metricLabel} (${group.periodLabel}): ${sides}`
    )
  }
  for (const hit of args.evidenceHits.slice(0, 3)) {
    const valueText = hit.observation ? ` — ${formatObservationAmount(hit.observation)}` : ''
    lines.push(
      `- [${hit.revisionId.slice(0, 8)} · ${formatAuthorityLabel(hit.authorityRank, t)}] ${hit.from} ${hit.relation} ${hit.to}${valueText}: "${hit.excerpt.replace(/\s+/g, ' ').trim().slice(0, 140)}"`
    )
  }
  lines.push(
    t(
      'investment.worldCanvas.askPromptFooter',
      'Review the citations above, highlight any unresolved discrepancies, and summarize key investment implications.'
    )
  )
  return lines.join('\n').slice(0, 1200)
}
