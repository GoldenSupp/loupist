import type { WorldPage, WorldQuery } from '../../../shared/loupist/world-query'
import type { StructuredInput, ImportPreview } from '../../../shared/loupist/import'
import type { Change } from './history'
import type { WorldEdit, WorldRevision } from '../../../shared/world-editor'
import type { GraphDestination } from '../graph/desktop'
import type { Reviewed } from '../graph/publication'
import type { Identity } from '../knowledge-boundary'
import type { ProcessingCommand, ProcessingSnapshot } from '../processing/settings'
import type { Review } from './proposal'
import { execute } from './journal'

export type JournalOperation =
  | { kind: 'manifest' }
  | { kind: 'transition'; review: string }
  | { kind: 'query'; request: WorldQuery; desktop: boolean }
  | {
      kind: 'structured'
      generation: number
      input: StructuredInput
      approval?: {
        review: string
        changes: {
          object: PassagePin['object']
          author: string
          recordedAt: string
          edit: WorldEdit
        }[]
      }
    }
  | { kind: 'page'; after: number; generation?: number }
  | { kind: 'import'; source: string; digest: string }
  | {
      kind: 'commit'
      restricted: boolean
      generation: number
      stamp: string
      change: Omit<Change, 'pin'>
      fingerprint: string
      capture?: {
        restricted: boolean
        object: Citation['object']
        selection: Citation['selection']
      }
    }

type Header = { scopeEpoch: string; configRevision: string }
type Citation = NonNullable<Reviewed['citations'][number]['value']>['pin']
export type PassagePin = Citation & { binding: string; grantEpoch: string }
export type AuthorNativeCommand = { op: 'author'; version: 1; identity: Identity } & (
  | { action: 'inspect' }
  | (Header & {
      action: 'journal'
      request: { destination: string; view: 'world' | 'lens'; operation: JournalOperation }
    })
)
export type AuthorCommand = { scope: GraphDestination } & (
  | {
      purpose: 'editor' | 'graph'
      passive?: true
      initialize?: true
      transition?: 'inspect' | { review: string }
      retrieval?: { request: WorldQuery; desktop: boolean }
      structured?: { input: StructuredInput; review?: string; requestId?: string }
      edit?: WorldEdit
      review?: Review
      restricted?: boolean
    }
  | { purpose: 'processing'; edit?: never; command: ProcessingCommand }
)
export type AuthorResult = {
  transition?: Header & { review: string; seq: number }
  page?: WorldPage
  preview?: ImportPreview & { revisionIds?: string[] }
  origins?: Record<string, string[]>
  processing?: ProcessingSnapshot
  reviewHead?: string
  revisions: WorldRevision[]
  receipt?: { requestId: string; revisionId: string }
  publication?: Reviewed
  verified?: Header & { sequence: string }
}
export type AuthorTurn = {
  directory: string
  profileId: string
  identity: Identity
  session?: object
  native: { author(command: AuthorNativeCommand, revoked: Int32Array): unknown }
  value: AuthorCommand
  revoked: Int32Array
  allowed(): boolean
}

export function runAuthor(turn: AuthorTurn): Promise<AuthorResult> {
  return execute(turn)
}
