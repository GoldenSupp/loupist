import { describe, expect, it } from 'vitest'
import type { PortfolioScope } from '../../../../shared/portfolio/portfolio'
import {
  buildPortfolioLedgerRows,
  computeConfirmedTotals,
  exportConfirmedPositionsCsv,
  PORTFOLIO_SOURCE_LABELS,
  resolvePortfolioSourceKind,
  type PortfolioGhostRow
} from './portfolio-ghost-diff'
import { createSamplePortfolioPositions } from './sample-research-data'

describe('portfolio ghost diff and confirmed ledger invariants', () => {
  it('places update/remove ghost rows inline under matching holdings and appends add ghosts without altering confirmed totals or exports', () => {
    const positions = createSamplePortfolioPositions()
    const ghosts: PortfolioGhostRow[] = [
      {
        proposalId: 'prop-luma-edit',
        positionId: 'sample-luma',
        op: 'update',
        name: 'LUMA',
        market: 'XNAS',
        currency: 'USD',
        unit: 'shares',
        beforeQuantity: '12',
        afterQuantity: '18',
        sourceKind: 'chat',
        sourceDetail: 'Proposal: hold 18 LUMA shares',
        observedUs: 1000
      },
      {
        proposalId: 'prop-nvda-add',
        positionId: 'sample-nvda',
        op: 'add',
        name: 'NVDA',
        market: 'XNAS',
        currency: 'USD',
        unit: 'shares',
        afterQuantity: '4',
        sourceKind: 'mcp',
        sourceDetail: 'broker-ledger-mcp',
        observedUs: 2000
      }
    ]

    const rows = buildPortfolioLedgerRows(positions, ghosts, 'saved')
    expect(rows).toHaveLength(3)
    expect(rows[0]).toMatchObject({
      kind: 'confirmed',
      sourceKind: 'saved',
      pendingGhost: { proposalId: 'prop-luma-edit', afterQuantity: '18' }
    })
    expect(rows[1]).toMatchObject({ kind: 'confirmed', pendingGhost: undefined })
    expect(rows[2]).toMatchObject({
      kind: 'ghost-add',
      ghost: { proposalId: 'prop-nvda-add', name: 'NVDA', sourceKind: 'mcp' }
    })

    // Confirmed totals must strictly ignore proposed +6 LUMA shares and +4 NVDA shares.
    const totals = computeConfirmedTotals(positions)
    expect(totals.positionCount).toBe(2)
    expect(totals.quantitiesByUnit.get('shares')).toBe(12)
    expect(totals.quantitiesByUnit.get('USD')).toBe(14250)

    // CSV export must contain only the 2 confirmed positions.
    const csv = exportConfirmedPositionsCsv(positions)
    expect(csv).toBe(
      [
        'positionId,name,market,currency,quantity,unit',
        '"sample-luma","LUMA","XNAS","USD","12","shares"',
        '"sample-usd","USD Cash Reserve","LOCAL","USD","14250.00","USD"'
      ].join('\n')
    )
    expect(csv).not.toContain('NVDA')
    expect(csv).not.toContain('"18"')
  })

  it('maps portfolio scopes to transparent source provenance badges', () => {
    const baseScope: PortfolioScope = {
      viewer: '["p1",null,null,null]',
      host: 'local',
      kind: 'project',
      owner: '["folder","research-1"]',
      workspace: 'folder:research-1',
      sessionId: 's1',
      accountId: null,
      mode: 'paper',
      sourceId: 'saved-manual',
      routeId: 'route-1',
      grantId: 'g1',
      stream: 'default',
      origin: 'conversation'
    }
    expect(resolvePortfolioSourceKind(baseScope)).toBe('saved')
    expect(resolvePortfolioSourceKind({ ...baseScope, sourceId: 'local-entry' })).toBe('paper')
    expect(
      resolvePortfolioSourceKind({
        ...baseScope,
        accountId: 'acc1',
        origin: 'tool',
        mode: 'live',
        sourceId: 'stream-1'
      })
    ).toBe('stream')
    expect(PORTFOLIO_SOURCE_LABELS).toEqual({
      chat: 'Chat',
      script: 'Script',
      mcp: 'MCP',
      stream: 'Stream',
      paper: 'Paper',
      saved: 'Saved'
    })
  })
})
