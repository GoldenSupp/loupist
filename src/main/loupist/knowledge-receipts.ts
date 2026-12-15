import type Database from '../sqlite/sync-database'
import type { SqliteRow as Row } from '../sqlite/sqlite-statement'
import { id } from '../../shared/rpc-contract/loupist-execution-params'
import { verifyRetainedBinding } from './knowledge-resolution'
import { checkFormat } from './sqlite-format'
import { key, owner, requireThat } from './contract'
import { binding, decision, type Binding, type Decision, type Identity } from './knowledge-boundary'
import type { Receipts } from './receipts'

function audience({ principal, ownerKind, storeWorkspaceId, sessionId, epoch }: Identity) {
  const { hostId, projectId, workspaceId, viewerId } = principal
  return key(
    'knowledge.audience',
    hostId,
    ownerKind,
    projectId,
    workspaceId,
    storeWorkspaceId,
    viewerId,
    sessionId,
    epoch
  )
}

function creatorKey(creator: Identity) {
  return key('knowledge.creator', audience(creator), owner(creator.principal), creator.actor)
}

function parseStage(row: Row, scope: string) {
  requireThat(typeof row.binding === 'string', 'corrupt')
  const link = binding.parse(JSON.parse(row.binding))
  requireThat(
    audience(link.creator) === scope &&
      creatorKey(link.creator) === row.owner &&
      link.input.requestId === row.request &&
      JSON.stringify(link) === row.binding,
    'corrupt'
  )
  return link
}

function parseDecision(row: Row, link: Binding, scope: string, draftId: string) {
  requireThat(typeof row.decision === 'string', 'corrupt')
  const current = decision.parse(JSON.parse(row.decision))
  const { user, apply, draftRevision, receipt } = current
  requireThat(
    user.actor === 'user' &&
      audience(user) === scope &&
      current.bindingHash === key('knowledge.binding', link) &&
      draftRevision === link.draftRevision &&
      apply.draftId === draftId &&
      apply.base === link.input.base &&
      apply.requestId === row.application &&
      (current.state === 'committed') === !!receipt &&
      (!receipt ||
        (receipt.requestId === apply.requestId &&
          receipt.draftId === draftId &&
          receipt.draftRevision === draftRevision &&
          receipt.revision === apply.base + 1)) &&
      JSON.stringify(current) === row.decision,
    'corrupt'
  )
  return current
}

export function verifyStages(db: Database, retained: boolean) {
  const stages = db.prepare('SELECT owner,request,audience,draft,binding FROM knowledge_stages')
  for (const row of stages.iterate()) {
    checkFormat(
      typeof row.audience === 'string' && (row.draft === null || id.safeParse(row.draft).success)
    )
    const link = parseStage(row, row.audience)
    if (retained) {
      verifyRetainedBinding(db, link)
    }
  }
  const history = db.prepare(`SELECT d.*,s.owner,s.request,s.binding,
    (SELECT max(seq) FROM knowledge_decisions WHERE audience=d.audience AND draft=d.draft) AS latest
    FROM knowledge_decisions d LEFT JOIN knowledge_stages s USING(audience,draft)`)
  for (const row of history.iterate()) {
    checkFormat(
      typeof row.seq === 'number' &&
        row.seq > 0 &&
        typeof row.audience === 'string' &&
        typeof row.draft === 'string'
    )
    const link = parseStage(row, row.audience)
    const { state } = parseDecision(row, link, row.audience, row.draft)
    checkFormat(row.latest === row.seq || (state !== 'pending' && state !== 'committed'))
  }
}

export class KnowledgeReceipts {
  private readonly store: Receipts

  constructor(store: Receipts) {
    this.store = store
  }

  reserve(link: Binding) {
    return this.store.transaction((db) => {
      const creator = creatorKey(link.creator)
      const body = JSON.stringify(binding.parse(link))
      db.prepare(`INSERT INTO knowledge_stages(owner,request,audience,binding)
        VALUES(?,?,?,?) ON CONFLICT(owner,request) DO NOTHING`).run(
        creator,
        link.input.requestId,
        audience(link.creator),
        body
      )
      const row = db
        .prepare('SELECT binding,draft FROM knowledge_stages WHERE owner=? AND request=?')
        .get(creator, link.input.requestId)
      requireThat(row?.binding === body, 'conflict')
      return row.draft
    })
  }

  attach(link: Binding, draftId: string) {
    this.store.transaction((db) => {
      const result = db
        .prepare(`UPDATE knowledge_stages SET draft=?
        WHERE owner=? AND request=? AND binding=? AND (draft IS NULL OR draft=?)`)
        .run(draftId, creatorKey(link.creator), link.input.requestId, JSON.stringify(link), draftId)
      requireThat(result.changes === 1, 'conflict')
    })
  }

  read(user: Identity, draftId: string) {
    return this.store.transaction((db) => {
      const scope = audience(user)
      const row = db
        .prepare('SELECT owner,request,binding FROM knowledge_stages WHERE audience=? AND draft=?')
        .get(scope, draftId)
      requireThat(row, 'denied')
      const link = parseStage(row, scope)
      const last = db
        .prepare(`SELECT application,decision FROM knowledge_decisions
        WHERE audience=? AND draft=? ORDER BY seq DESC LIMIT 1`)
        .get(scope, draftId)
      const current = last && parseDecision(last, link, scope, draftId)
      return { link, current }
    })
  }

  offer(next: Decision) {
    this.store.transaction((db) => {
      const { user, apply } = next
      const scope = audience(user)
      const last = db
        .prepare(`SELECT decision FROM knowledge_decisions
        WHERE audience=? AND draft=? ORDER BY seq DESC LIMIT 1`)
        .get(scope, apply.draftId)
      if (last) {
        const previous = decision.parse(JSON.parse(String(last.decision)))
        requireThat(previous.state !== 'pending' && previous.state !== 'committed', 'conflict')
      }
      db.prepare(
        'INSERT INTO knowledge_decisions(application,audience,draft,decision) VALUES(?,?,?,?)'
      ).run(apply.requestId, scope, apply.draftId, JSON.stringify(decision.parse(next)))
    })
  }

  transition(
    previous: Decision,
    state: Exclude<Decision['state'], 'offered'>,
    receipt?: Decision['receipt']
  ): Decision {
    return this.store.transaction((db) => {
      const approving = state === 'pending' || state === 'declined'
      requireThat(
        previous.state === (approving ? 'offered' : 'pending') &&
          (state === 'committed') === !!receipt,
        'conflict'
      )
      const next = decision.parse({ ...previous, state, receipt })
      const changed = db
        .prepare(`UPDATE knowledge_decisions SET decision=?
        WHERE application=? AND decision=? AND seq=(
          SELECT max(seq) FROM knowledge_decisions WHERE audience=? AND draft=?
        )`)
        .run(
          JSON.stringify(next),
          previous.apply.requestId,
          JSON.stringify(previous),
          audience(previous.user),
          previous.apply.draftId
        )
      requireThat(changed.changes === 1, 'stale')
      return next
    })
  }
}
