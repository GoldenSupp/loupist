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

export class KnowledgeReceipts {
  private readonly store: Receipts

  constructor(store: Receipts) {
    this.store = store
    store.transaction((db) =>
      db.exec(`
      CREATE TABLE IF NOT EXISTS knowledge_stages(
        owner TEXT NOT NULL, request TEXT NOT NULL, audience TEXT NOT NULL, draft TEXT,
        binding TEXT NOT NULL, PRIMARY KEY(owner, request), UNIQUE(audience, draft)
      );
      CREATE TABLE IF NOT EXISTS knowledge_decisions(
        seq INTEGER PRIMARY KEY, application TEXT NOT NULL UNIQUE, audience TEXT NOT NULL,
        draft TEXT NOT NULL, decision TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS knowledge_history ON knowledge_decisions(audience, draft, seq);
    `)
    )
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
      const link = binding.parse(JSON.parse(String(row.binding)))
      requireThat(
        audience(link.creator) === scope &&
          creatorKey(link.creator) === row.owner &&
          link.input.requestId === row.request,
        'corrupt'
      )
      const last = db
        .prepare(`SELECT application,decision FROM knowledge_decisions
        WHERE audience=? AND draft=? ORDER BY seq DESC LIMIT 1`)
        .get(scope, draftId)
      const current = last && decision.parse(JSON.parse(String(last.decision)))
      if (current) {
        requireThat(
          current.user.actor === 'user' &&
            audience(current.user) === scope &&
            current.bindingHash === key('knowledge.binding', link) &&
            current.draftRevision === link.draftRevision &&
            current.apply.draftId === draftId &&
            current.apply.base === link.input.base &&
            current.apply.requestId === last.application &&
            (current.state === 'committed') === !!current.receipt,
          'corrupt'
        )
      }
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
