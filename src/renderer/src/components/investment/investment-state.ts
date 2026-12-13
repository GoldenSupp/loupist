import { createStore } from 'zustand/vanilla'
import type { CatalogAsset } from '../../../../shared/asset-catalog'
import type { DecimalProvenance } from '../../../../shared/lens-perspective'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'

export const knowledgeViews = ['world', 'lens', 'custom'] as const
export type KnowledgeView = (typeof knowledgeViews)[number]
export type InvestmentView = 'setup' | 'watch' | 'portfolio' | KnowledgeView
export type InvestmentScope = {
  viewer: string
  host: ExecutionHostId
  kind: 'project' | 'bot'
  owner: string
  workspace: string
  instance?: string
}
export type Session = { id: string; label: string }
export type Definition = { enabled: boolean; text: string }
export type Configuration = Record<KnowledgeView, Definition> & { customName: string }
export type Citation = {
  sourceId: string
  objectId: string
  source: string
  object: string
  revision: string
  location: string
  excerpt: string
  provenance?: DecimalProvenance
}
export type SourceGrant = {
  id: string
  workspaceKey: string
  sessionId: string
  signal: AbortSignal
  citation: Citation
}
type Reference = { citation: Citation; grantId?: string }
export type Design = {
  proposal: Configuration
  goal: string
  excerpt: string
  references: Reference[]
  review?: { revision: number; proposal: Configuration }
}
export type Asset = { name: string; market: string; currency: string; candidate?: CatalogAsset }
export type Workspace = {
  selected: string | null
  editing: boolean
  drafts: ReadonlyMap<string | null, Design>
  grants: ReadonlyMap<string, SourceGrant>
  pinned?: Reference
  asset: Asset
  statements: ReadonlyMap<string, string>
  sampleEnabled?: boolean
  openChartSymbols?: readonly string[]
}
type State = {
  history: Configuration[]
  assets: { id: string; asset: Asset }[]
  workspaces: ReadonlyMap<string, Workspace>
}

export function ownerKey(scope: InvestmentScope): string {
  return JSON.stringify([scope.viewer, scope.host, scope.kind, scope.owner])
}

export function workspaceKey(scope: InvestmentScope): string {
  return JSON.stringify([ownerKey(scope), scope.workspace, scope.instance])
}

export function viewEntity(scope: InvestmentScope, view: InvestmentView): string {
  // Only layout identity travels with a tab. Text, viewer and conversation stay in this window.
  return JSON.stringify(['investment', scope.host, scope.kind, scope.owner, scope.instance, view])
}

const emptyConfiguration: Configuration = {
  world: { enabled: false, text: '' },
  lens: { enabled: false, text: '' },
  custom: { enabled: false, text: '' },
  customName: ''
}
export const emptyWorkspace: Workspace = {
  selected: null,
  editing: false,
  drafts: new Map(),
  grants: new Map(),
  asset: { name: '', market: '', currency: '' },
  statements: new Map()
}
export function newDesign(current?: Configuration): Design {
  return { proposal: current ?? emptyConfiguration, goal: '', excerpt: '', references: [] }
}
export function sameCitation(a: Citation, b: Citation): boolean {
  return (
    a.sourceId === b.sourceId &&
    a.objectId === b.objectId &&
    a.revision === b.revision &&
    a.location === b.location
  )
}
export function canReview(proposal: Configuration): boolean {
  return (
    !proposal.custom.enabled || Boolean(proposal.customName.trim() && proposal.custom.text.trim())
  )
}
export function createInvestmentState() {
  return createStore<State>(() => ({ history: [], assets: [], workspaces: new Map() }))
}
type Book = ReturnType<typeof createInvestmentState>

export function workspaceActions(book: Book, scope: InvestmentScope) {
  const key = workspaceKey(scope)
  const read = () => book.getState().workspaces.get(key) ?? emptyWorkspace
  function update(patch: Partial<Workspace>): void {
    book.setState((state) => ({
      workspaces: new Map(state.workspaces).set(key, { ...read(), ...patch })
    }))
  }
  function change(session: string | null, draft: Design | null): void {
    const drafts = new Map(read().drafts)
    if (draft) {
      drafts.set(session, draft)
    } else {
      drafts.delete(session)
    }
    update({ drafts })
  }
  function edit(
    session: string | null,
    patch: Partial<Omit<Design, 'review' | 'references'>>
  ): void {
    const draft = read().drafts.get(session) ?? newDesign(book.getState().history.at(-1))
    change(session, { ...draft, ...patch, review: undefined })
  }
  function authorized(session: string | null, ref: Reference): boolean {
    if (ref.grantId === undefined) {
      const { sourceId, objectId, revision, excerpt } = ref.citation
      const view = knowledgeViews.find((candidate) => candidate === objectId)
      const config = book.getState().history[Number(revision.slice(1)) - 1]
      return (
        sourceId === scope.owner &&
        !!view &&
        revision.startsWith('v') &&
        !!config?.[view].enabled &&
        config[view].text === excerpt
      )
    }
    const grant = read().grants.get(ref.grantId)
    return (
      !!grant &&
      !grant.signal.aborted &&
      grant.sessionId === session &&
      grant.citation === ref.citation
    )
  }
  function revoke(grant: SourceGrant): void {
    const workspace = read()
    if (workspace.grants.get(grant.id) !== grant) {
      return
    }
    const grants = new Map(workspace.grants)
    grants.delete(grant.id)
    const drafts = new Map(workspace.drafts)
    const draft = drafts.get(grant.sessionId)
    if (draft?.references.some((ref) => ref.grantId === grant.id)) {
      drafts.set(grant.sessionId, {
        ...draft,
        review: undefined,
        references: draft.references.filter((ref) => ref.grantId !== grant.id)
      })
    }
    update({
      grants,
      drafts,
      pinned: workspace.pinned?.grantId === grant.id ? undefined : workspace.pinned
    })
  }
  return {
    update(
      patch: Partial<
        Pick<Workspace, 'editing' | 'pinned' | 'asset' | 'sampleEnabled' | 'openChartSymbols'>
      >
    ) {
      if (patch.pinned && (patch.pinned.grantId !== undefined || !authorized(null, patch.pinned))) {
        return
      }
      update(patch)
    },
    edit,
    begin(session: string | null) {
      if (!read().drafts.has(session)) {
        edit(session, {})
      }
      update({ selected: session, editing: true })
    },
    discard(session: string | null) {
      change(session, null)
      update({ editing: false })
    },
    grant(grant: SourceGrant) {
      if (
        !grant.id ||
        !grant.sessionId ||
        grant.workspaceKey !== key ||
        grant.signal.aborted ||
        read().grants.has(grant.id)
      ) {
        return
      }
      grant.signal.addEventListener('abort', () => revoke(grant), { once: true })
      update({ grants: new Map(read().grants).set(grant.id, grant) })
    },
    cite(session: string, ref: Reference) {
      if (!authorized(session, ref)) {
        return
      }
      const draft = read().drafts.get(session) ?? newDesign(book.getState().history.at(-1))
      if (!draft.references.some((item) => sameCitation(item.citation, ref.citation))) {
        change(session, { ...draft, references: [...draft.references, ref], review: undefined })
      }
    },
    remove(session: string | null, ref: Reference) {
      const draft = read().drafts.get(session)
      if (draft) {
        change(session, {
          ...draft,
          review: undefined,
          references: draft.references.filter((item) => item !== ref)
        })
      }
    },
    review(session: string | null) {
      const draft = read().drafts.get(session)
      if (
        !draft ||
        !canReview(draft.proposal) ||
        !draft.references.every((ref) => authorized(session, ref))
      ) {
        return
      }
      const { history } = book.getState()
      const current = history.at(-1) ?? emptyConfiguration
      const proposal = { ...draft.proposal }
      for (const view of knowledgeViews) {
        if (!proposal[view].enabled) {
          proposal[view] = { ...current[view], enabled: false }
        }
      }
      if (!proposal.custom.enabled) {
        proposal.customName = current.customName
      }
      change(session, { ...draft, review: { revision: history.length, proposal } })
    },
    apply(session: string | null, reviewed: Design): boolean {
      const workspace = read()
      const { history, workspaces } = book.getState()
      if (
        !workspace.editing ||
        workspace.selected !== session ||
        workspace.drafts.get(session) !== reviewed ||
        reviewed.review?.revision !== history.length ||
        !reviewed.references.every((ref) => authorized(session, ref))
      ) {
        return false
      }
      const drafts = new Map(workspace.drafts)
      if (session === null) {
        drafts.delete(session)
      } else {
        drafts.set(session, { ...reviewed, review: undefined, proposal: reviewed.review.proposal })
      }
      book.setState({
        history: [...history, reviewed.review.proposal],
        workspaces: new Map(workspaces).set(key, { ...workspace, drafts, editing: false })
      })
      return true
    },
    statement(session: string, text: string) {
      update({ statements: new Map(read().statements).set(session, text) })
    },
    addAsset() {
      const { asset } = read()
      if (!asset.name.trim()) {
        return
      }
      const entry = { id: createNonSecureContextUuid(), asset }
      book.setState((state) => ({ assets: [...state.assets, entry] }))
      update({ asset: emptyWorkspace.asset })
    },
    removeAsset(id: string) {
      book.setState((state) => ({ assets: state.assets.filter((item) => item.id !== id) }))
    }
  }
}
