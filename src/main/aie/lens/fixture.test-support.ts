import type { LensInput } from './lens'
import type { Reservation, SleepBudget, WatchHost } from './idea-watch'

export function fixture() {
  const input: LensInput = {
    head: {
      schema: 1,
      scope: {
        ownerKind: 'project',
        storeWorkspaceId: 'store',
        principal: {
          hostId: 'offline',
          projectId: 'project',
          workspaceId: 'folder:one',
          viewerId: 'viewer',
          callerKey: 'caller'
        },
        sessionId: 'session',
        epoch: 'epoch',
        actor: 'user'
      },
      publishedRevision: 7,
      definitionRevision: 3,
      fingerprint: 'a'.repeat(64),
      seq: 1
    },
    computations: [
      { id: 'dependent', requires: ['check'], support: [], counter: [] },
      {
        id: 'check',
        requires: [],
        support: [{ stream: 'first', test: { op: 'above', decimal: '9007199254740992.1' } }],
        counter: [{ stream: 'other', test: { op: 'equals', value: true } }]
      }
    ],
    readings: ['first', 'other'].map((stream, index) => ({
      stream,
      revision: 1,
      value: index ? false : '9007199254740992.11',
      node: { id: stream, revision: 2 },
      edge: {
        id: stream,
        revision: 4,
        from: { id: stream, revision: 2 },
        to: { id: 'subject', revision: 3 }
      },
      citationRef: { id: stream, revision: 5 },
      citation: {
        object: { sourceId: stream, objectId: 'note', revision: 'a', representation: 'text' },
        routeId: 'user',
        digest: 'b'.repeat(64),
        selection: { start: 0, end: 3 },
        selectedDigest: 'c'.repeat(64)
      }
    }))
  }
  const controller = new AbortController()
  const grant = { signal: controller.signal, current: () => input }
  const account: SleepBudget = {
    budgetId: 'daily',
    utcDay: 0,
    revision: 1,
    dailyAllocation: 100,
    maxCost: 2,
    runs: []
  }
  const reservations: Reservation[] = []
  const host: WatchHost = {
    now: () => 100,
    delivery: (head) => ({
      occurrenceId: `event-${head.seq}`,
      observedAt: host.now(),
      delivery: 'live'
    }),
    resolve: () => ({
      computation: 'dependent',
      when: 'supported',
      budgetId: 'daily',
      automation: {
        source: 'lens',
        signal: 'condition',
        version: 'v1',
        generation: 1,
        ruleId: 'review',
        revision: 1,
        holdMs: 0,
        suppressMs: 0,
        maxLagMs: 10,
        overlap: 'skip',
        targets: [{ kind: 'notify', targetId: 'local', targetVersion: 'one' }]
      }
    }),
    accounting: () => account,
    reserve: (reservation) => {
      reservations.push(reservation)
      account.runs.push({ requestId: reservation.activation.requestId, units: account.maxCost })
      account.revision++
      return 'reserved'
    }
  }
  return { input, controller, grant, host, account, reservations }
}
