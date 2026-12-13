import { translate } from '@/i18n/i18n'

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
        fromTitle: 'LUMA · Luma Photonics Corp.',
        relation: 'correlated with',
        toId: 'node-thesis',
        toTitle: 'HBM4 Packaging Tightness',
        sourceKind: 'chat',
        sourceDetail: 'Sample synthesis · Temporal co-occurrence only'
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
