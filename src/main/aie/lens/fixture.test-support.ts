import type { LensInput } from './lens'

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
  return { input, controller, grant }
}
