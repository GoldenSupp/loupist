import { describe, expect, it } from 'vitest'
import {
  acceptProposedWorldEdge,
  createSampleWorldProposalState,
  dismissProposedWorldEdge
} from './world-proposal-state'

describe('world proposed edge dismiss and accept invariants', () => {
  it('removes ONLY the preview edge on dismiss and preserves all confirmed nodes and edges', () => {
    const initial = createSampleWorldProposalState()
    const afterDismiss = dismissProposedWorldEdge(initial, 'prop-hbm4')

    expect(afterDismiss.proposedEdges).toEqual([])
    expect(afterDismiss.dismissedIds).toEqual(['prop-hbm4'])
    expect(afterDismiss.confirmedNodes).toEqual(initial.confirmedNodes)
    expect(afterDismiss.confirmedEdges).toEqual(initial.confirmedEdges)
    expect(afterDismiss.confirmedNodes).toHaveLength(3)
    expect(afterDismiss.confirmedEdges).toHaveLength(2)

    // Dismissing a non-existent proposal is a no-op returning the original state.
    expect(dismissProposedWorldEdge(afterDismiss, 'missing')).toBe(afterDismiss)
  })

  it('promotes the proposed edge and missing thesis node on explicit accept', () => {
    const initial = createSampleWorldProposalState()
    const accepted = acceptProposedWorldEdge(initial, 'prop-hbm4')

    expect(accepted.proposedEdges).toEqual([])
    expect(accepted.confirmedNodes).toHaveLength(4)
    expect(accepted.confirmedNodes.at(-1)).toEqual({
      id: 'node-thesis',
      type: 'Thesis',
      title: 'HBM4 Packaging Tightness',
      meta: 'Published thesis'
    })
    expect(accepted.confirmedEdges).toHaveLength(3)
    expect(accepted.confirmedEdges.at(-1)).toEqual({
      id: 'accepted-prop-hbm4',
      fromId: 'node-luma',
      relation: 'correlated with',
      toId: 'node-thesis'
    })
  })
})
