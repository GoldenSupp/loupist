import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

export type WorldNodeCardType = 'Entity' | 'Event' | 'Thesis' | 'Source' | 'Record'

export type WorldNodeCardItem = {
  id: string
  type: WorldNodeCardType
  title: string
  meta?: string
  eventDate?: string
  publishedAt?: string
}

export type ProposedWorldEdge = {
  proposalId: string
  fromId: string
  fromTitle: string
  relation: string
  toId: string
  toTitle: string
  sourceKind: 'chat' | 'script' | 'mcp' | 'stream'
  sourceDetail: string
}

export type ConfirmedWorldEdge = {
  id: string
  fromId: string
  relation: string
  toId: string
}

export type WorldProposalState = {
  confirmedNodes: readonly WorldNodeCardItem[]
  confirmedEdges: readonly ConfirmedWorldEdge[]
  proposedEdges: readonly ProposedWorldEdge[]
  dismissedIds: readonly string[]
}

export function createSampleWorldProposalState(): WorldProposalState {
  return {
    confirmedNodes: [
      {
        id: 'node-luma',
        type: 'Entity',
        title: translate('investment.world.sample.lumaTitle', 'LUMA · Luma Photonics Corp.'),
        meta: 'XNAS · Optical interconnects'
      },
      {
        id: 'node-briefing',
        type: 'Event',
        title: translate('investment.world.sample.briefingTitle', 'Q3 Investor Briefing'),
        meta: '+4.97% 1D on 508,000 vol',
        eventDate: '2026-10-19',
        publishedAt: '2026-10-20'
      },
      {
        id: 'node-note',
        type: 'Source',
        title: translate('investment.world.sample.noteTitle', 'Briefing.md · Lines 12–14'),
        meta: 'HBM4 packaging lead-time excerpt'
      }
    ],
    confirmedEdges: [
      {
        id: 'edge-briefing',
        fromId: 'node-luma',
        relation: 'disclosed in',
        toId: 'node-briefing'
      },
      {
        id: 'edge-note',
        fromId: 'node-briefing',
        relation: 'excerpted in',
        toId: 'node-note'
      }
    ],
    proposedEdges: [
      {
        proposalId: 'prop-hbm4',
        fromId: 'node-luma',
        fromTitle: translate('investment.world.sample.lumaTitle', 'LUMA · Luma Photonics Corp.'),
        relation: 'correlated with',
        toId: 'node-thesis',
        toTitle: translate('investment.world.sample.thesisTitle', 'HBM4 Packaging Tightness'),
        sourceKind: 'chat',
        sourceDetail: translate(
          'investment.world.sample.proposalDetail',
          'Earnings briefing co-occurrence'
        )
      }
    ],
    dismissedIds: []
  }
}

/** Dismiss removes ONLY the preview edge and leaves all confirmed nodes and edges untouched. */
export function dismissProposedWorldEdge(
  state: WorldProposalState,
  proposalId: string
): WorldProposalState {
  if (!state.proposedEdges.some((edge) => edge.proposalId === proposalId)) {
    return state
  }
  return {
    ...state,
    proposedEdges: state.proposedEdges.filter((edge) => edge.proposalId !== proposalId),
    dismissedIds: [...state.dismissedIds, proposalId]
  }
}

/** Accept promotes the proposed edge into confirmed state explicitly. */
export function acceptProposedWorldEdge(
  state: WorldProposalState,
  proposalId: string
): WorldProposalState {
  const proposal = state.proposedEdges.find((edge) => edge.proposalId === proposalId)
  if (!proposal) {
    return state
  }
  const hasToNode = state.confirmedNodes.some((node) => node.id === proposal.toId)
  const nextNodes = hasToNode
    ? state.confirmedNodes
    : [
        ...state.confirmedNodes,
        {
          id: proposal.toId,
          type: 'Thesis' as const,
          title: proposal.toTitle,
          meta: 'Published thesis'
        }
      ]
  return {
    ...state,
    confirmedNodes: nextNodes,
    confirmedEdges: [
      ...state.confirmedEdges,
      {
        id: `accepted-${proposal.proposalId}`,
        fromId: proposal.fromId,
        relation: proposal.relation,
        toId: proposal.toId
      }
    ],
    proposedEdges: state.proposedEdges.filter((edge) => edge.proposalId !== proposalId)
  }
}

export function localizedWorldNodeType(type: WorldNodeCardType, t: Translate): string {
  switch (type) {
    case 'Entity':
      return t('investment.world.sample.typeEntity', 'Entity')
    case 'Event':
      return t('investment.world.sample.typeEvent', 'Event')
    case 'Source':
      return t('investment.world.sample.typeSource', 'Source')
    case 'Thesis':
      return t('investment.world.sample.typeThesis', 'Thesis')
    case 'Record':
      return type
  }
}

function localizedSampleRelation(relation: string, t: Translate): string {
  switch (relation) {
    case 'disclosed in':
      return t('investment.world.sample.disclosedRelation', 'disclosed in')
    case 'excerpted in':
      return t('investment.world.sample.excerptedRelation', 'excerpted in')
    case 'correlated with':
      return t('investment.world.sample.correlatedRelation', 'correlated with')
    default:
      return relation
  }
}

function localizedSampleNodeTitle(id: string, fallback: string, t: Translate): string {
  switch (id) {
    case 'node-luma':
      return t('investment.world.sample.lumaTitle', fallback)
    case 'node-briefing':
      return t('investment.world.sample.briefingTitle', fallback)
    case 'node-note':
      return t('investment.world.sample.noteTitle', fallback)
    case 'node-thesis':
      return t('investment.world.sample.thesisTitle', fallback)
    default:
      return fallback
  }
}

function localizedSampleNodeMeta(
  id: string,
  fallback: string | undefined,
  t: Translate
): string | undefined {
  switch (id) {
    case 'node-luma':
      return t('investment.world.sample.lumaMeta', 'XNAS · Optical interconnects')
    case 'node-briefing':
      return t('investment.world.sample.briefingMeta', '+4.97% 1D on 508,000 vol')
    case 'node-note':
      return t('investment.world.sample.noteMeta', 'HBM4 packaging lead-time excerpt')
    case 'node-thesis':
      return t('investment.world.sample.thesisMeta', 'Published thesis')
    default:
      return fallback
  }
}

/** Localizes sample graph entities/relations at render time across runtime locale switches. */
export function displayWorldProposalState(
  state: WorldProposalState,
  t: Translate
): WorldProposalState {
  return {
    confirmedNodes: state.confirmedNodes.map((node) => ({
      ...node,
      title: localizedSampleNodeTitle(node.id, node.title, t),
      meta: localizedSampleNodeMeta(node.id, node.meta, t)
    })),
    confirmedEdges: state.confirmedEdges.map((edge) => ({
      ...edge,
      relation: localizedSampleRelation(edge.relation, t)
    })),
    proposedEdges: state.proposedEdges.map((proposal) => ({
      ...proposal,
      fromTitle: localizedSampleNodeTitle(proposal.fromId, proposal.fromTitle, t),
      toTitle: localizedSampleNodeTitle(proposal.toId, proposal.toTitle, t),
      relation: localizedSampleRelation(proposal.relation, t),
      sourceDetail:
        proposal.proposalId === 'prop-hbm4'
          ? t('investment.world.sample.proposalDetail', proposal.sourceDetail)
          : proposal.sourceDetail
    })),
    dismissedIds: state.dismissedIds
  }
}
