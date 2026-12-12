import { createHash } from 'node:crypto'
import { expect, test } from 'vitest'
import { key } from '../contract'
import { createPublicationJournal, type Reviewed } from './publication'
import { command, readWorld, type WorldResult } from './world'
import { project } from './projection'

const witness = { id: 'proof', revision: '1' }
const source = { id: 'private-record', revision: '1' }
const principal = {
  hostId: 'local',
  workspaceId: 'folder:one',
  projectId: 'project',
  viewerId: 'private-viewer',
  callerKey: 'private-caller'
}
const actor = {
  principal,
  actor: 'user' as const,
  epoch: 'private-epoch',
  sessionId: 'session',
  ownerKind: 'project' as const,
  storeWorkspaceId: key('knowledge.workspace', principal.workspaceId, undefined)
}
const scope = {
  viewer: 'viewer',
  host: 'local' as const,
  workspace: principal.workspaceId,
  kind: 'project' as const,
  owner: '["project","project"]',
  sessionId: actor.sessionId,
  view: 'world' as const
}
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const pin = {
  object: {
    sourceId: 'private-source',
    objectId: 'private-object',
    revision: 'old',
    representation: 'text'
  },
  routeId: 'private-route',
  selection: { start: 1, end: 4 },
  digest: digest('[한]'),
  selectedDigest: digest('한')
}
const version = {
  publication: '1',
  authority: '9007199254740993',
  scopeEpoch: '1',
  configRevision: '1'
}
const fact = { label: 'Authored', citations: [witness] }
function publication(): Reviewed {
  return {
    schema: 1,
    profileId: 'local',
    scope,
    head: { ...version, identity: actor },
    query: { seeds: [source], hops: 1, maxNodes: 16, maxEdges: 4 },
    citations: [
      {
        key: witness,
        value: {
          pin,
          source: 'Document',
          object: 'Page',
          evidence: { kind: 'passage', binding: digest('route'), grantEpoch: '1' }
        }
      }
    ],
    nodes: [{ key: source, value: { ...fact, state: 'active', author: 'Owner' } }],
    edges: []
  }
}
function result(): WorldResult {
  return {
    schema: 1,
    ...version,
    nodes: [{ ...fact, key: source, score: 1, hops: 0 }],
    edges: [],
    citations: [{ key: witness, pin, selected: '한' }],
    truncated: false
  }
}
function reviewed(data: Reviewed) {
  const journal = createPublicationJournal(() => true)
  journal.publish(data)
  const edition = journal.current()
  if (!edition) {
    throw new Error('missing')
  }
  return edition
}
test('publication changes retire the previous edition and preserve tombstones and immutable authorship', () => {
  const journal = createPublicationJournal(() => true)
  journal.publish(publication())
  const active = journal.current()
  const next = publication()
  next.head = { ...next.head, publication: '2', authority: '9007199254740994' }
  next.nodes = []
  expect(() => journal.publish(next)).toThrow('conflict')
  next.nodes = [{ key: source, value: null }]
  expect(() => journal.publish(next)).toThrow('conflict')
  expect(active?.signal.aborted).toBe(false)
  next.nodes = [{ key: { ...source, revision: '2' }, value: null }]
  journal.publish(next)
  expect(active?.signal.aborted).toBe(true)
  expect(journal.history()[0].nodes[0].value?.author).toBe('Owner')
  expect(journal.current()?.data.nodes[0].value).toBeNull()
  expect(() => journal.publish(publication())).toThrow('stale')
  expect(() => journal.publish({ ...next, schema: JSON.parse('2') })).toThrow()
  expect(journal.history()).toHaveLength(2)
})
test('World keeps full decimal revisions and the exact selected UTF-8 bytes while excluding private fields', () => {
  const data = publication()
  const record = data.nodes[0].value
  if (record) {
    record.author = principal.viewerId
  }
  const grant = { ...data, enrolled: true, canRead: true, canResolve: true }
  const query = command(data, grant)
  expect(query.current.authority).toBe('9007199254740993')
  expect(query.input.citations[0].value).toEqual({
    kind: 'passage',
    pin: { ...pin, binding: digest('route'), grantEpoch: '1' }
  })
  const revoked = new Int32Array(new SharedArrayBuffer(4))
  const value = readWorld(query, revoked, () => actor, result)
  const edition = reviewed(data)
  const packet = project(edition, value, 'session-epoch', edition.signal)
  expect(packet.snapshot.nodes[0].citations[0]).toMatchObject({ revision: 'old', excerpt: '한' })
  expect(JSON.stringify(packet)).not.toMatch(
    /private-|selectedDigest|authority|configRevision|routeId|fingerprint|binding/
  )
  value.citations[0].selected = '글'
  expect(() => project(edition, value, 'session-epoch', edition.signal)).toThrow('denied')
  expect(() =>
    readWorld(
      query,
      revoked,
      () => actor,
      () => ({ ...result(), publication: '2' })
    )
  ).toThrow('stale')
  expect(() => command(data, { ...grant, canResolve: false })).toThrow('denied')
})
test('Lens requires exact observation provenance and a complete cut before exposing adopted, unedited findings', () => {
  const data = publication()
  data.scope = { ...scope, view: 'lens' }
  const original = JSON.stringify({
    version: 1,
    measurement: {
      assetId: '0123456789abcdef0123456789abcdef',
      metric: 'Amount',
      startUs: 1,
      endUs: 2,
      basis: 'actual',
      measurementScope: 'single',
      unit: 'units',
      denomination: 'nonMonetary'
    },
    complete: true,
    value: { value: '1.02', scale: 2 }
  })
  const citation = {
    ...pin,
    selection: { start: 0, end: original.length },
    digest: digest(original),
    selectedDigest: digest(original)
  }
  const start = original.indexOf('1.02')
  const display = { selection: { start, end: start + 4 }, selectedDigest: digest('1.02') }
  data.citations[0].value = {
    pin: citation,
    source: 'Document',
    object: 'Page',
    evidence: { kind: 'observation', stream: 'amount', revision: '1', display }
  }
  const nativeResult = () => ({
    ...result(),
    citations: [{ key: witness, pin: citation, selected: original }]
  })
  const granted = command(data, { ...data, enrolled: true, canRead: true, canResolve: true })
  expect(granted.input.citations[0].value).toEqual({
    kind: 'observation',
    stream: 'amount',
    revision: '1'
  })
  data.lens = {
    snapshot: true,
    generation: 1,
    input: {
      head: {
        schema: 1,
        scope: actor,
        publishedRevision: 1,
        definitionRevision: 1,
        fingerprint: digest('definition'),
        seq: 1
      },
      computations: [
        {
          id: 'review',
          requires: [],
          support: [{ stream: 'amount', test: { op: 'above', decimal: '1.01' } }],
          counter: []
        }
      ],
      readings: [
        {
          stream: 'amount',
          revision: 1,
          value: '1.02',
          node: { id: source.id, revision: 1 },
          citationRef: { id: witness.id, revision: 1 },
          citation
        }
      ]
    },
    adopted: [{ computation: 'review', when: 'supported', node: source }]
  }
  const read = (view: WorldResult) => {
    const edition = reviewed(data)
    return project(edition, view, 'epoch', edition.signal)
  }
  const packet = read(nativeResult())
  expect(packet.nodes).toHaveLength(1)
  expect(packet.citations[0].excerpt).toBe('1.02')
  expect(JSON.stringify(packet)).not.toMatch(/0123456789abcdef|measurement|assetId/)
  data.lens.input.readings[0].value = '1.03'
  expect(() => read(nativeResult())).toThrow('denied')
  data.lens.input.readings[0].value = '1.02'
  display.selection.end++
  expect(() => read(nativeResult())).toThrow('denied')
  display.selection.end--
  const continuity = createPublicationJournal(() => true)
  continuity.publish(data)
  const next = structuredClone(data)
  next.head.publication = '2'
  next.head.authority = '9007199254740994'
  if (!next.lens) {
    throw new Error('missing')
  }
  next.lens.input.head.publishedRevision = 2
  expect(() => continuity.publish(next)).toThrow('stale')
  next.lens.generation = 2
  continuity.publish(next)
  expect(continuity.history()).toHaveLength(2)
  expect(() => read({ ...nativeResult(), truncated: true })).toThrow('denied')
  expect(() => read({ ...nativeResult(), nodes: [] })).toThrow('denied')
  data.lens.input.readings[0].revision = 2
  expect(() => read(nativeResult())).toThrow('denied')
  data.lens.input.readings[0].revision = 1
  data.lens.input.computations[0].userEdit = { revision: 1, text: 'Private note' }
  expect(read(nativeResult()).nodes).toEqual([])
  expect(read(nativeResult()).citations).toEqual([])
  data.lens.input.readings = []
  expect(read(nativeResult()).nodes).toEqual([])
})
