import type { Translate } from '@/i18n/use-translate'
import type { WorldPage } from '../../../../../shared/loupist/world-query'

export const worldRoleColors = {
  figures: '--status-success',
  subject: '--callout-note',
  connector: '--callout-important',
  counterpart: '--muted-foreground',
  cluster: '--callout-note'
} as const

export type WorldRole = keyof typeof worldRoleColors

export function worldRoleLabels(t: Translate): Record<WorldRole, string> {
  return {
    figures: t('investment.worldCanvas.hasFigures', 'With figures'),
    subject: t('investment.worldCanvas.subject', 'Subject'),
    connector: t('investment.worldCanvas.connector', 'Intermediary'),
    counterpart: t('investment.worldCanvas.counterpart', 'Counterpart'),
    cluster: t('investment.worldCanvas.kindCluster', 'Cluster')
  }
}

// Use roles from the visible graph. An entity's name alone doesn't identify its business or sector.
export function worldNodeRoles(page: WorldPage): Map<string, WorldRole> {
  const observed = new Set(page.hits.filter((hit) => hit.observation).map((hit) => hit.fromId))
  const incoming = new Set(page.edges.map((edge) => edge.to))
  const outgoing = new Set(page.edges.map((edge) => edge.from))
  return new Map(
    page.nodes.map((node) => {
      const role =
        node.kind === 'supernode'
          ? 'cluster'
          : observed.has(node.id) || node.citations.some((c) => c.cell)
            ? 'figures'
            : !incoming.has(node.id)
              ? 'subject'
              : outgoing.has(node.id)
                ? 'connector'
                : 'counterpart'
      return [node.id, role]
    })
  )
}
