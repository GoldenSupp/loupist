import type { WorldEdit, WorldRevision } from '../../../shared/world-editor'
import type { GraphDestination } from '../graph/desktop'
import type { Reviewed } from '../graph/publication'
import type { Identity } from '../knowledge-boundary'
import type { ProcessingCommand, ProcessingSnapshot } from '../processing/settings'
import type { Review } from './proposal'
import { execute } from './journal'

type Header = { scopeEpoch: string; configRevision: string }
type Citation = NonNullable<Reviewed['citations'][number]['value']>['pin']
export type PassagePin = Citation & { binding: string; grantEpoch: string }
export type AuthorNativeCommand = { op: 'author'; version: 1; identity: Identity } & (
  | { action: 'inspect' }
  | (Header & {
      action: 'capture'
      routeId: string
      object: Citation['object']
      source: string
      selection: Citation['selection']
    })
  | (Header & { action: 'verify'; pins: PassagePin[] })
)
export type AuthorCommand = { scope: GraphDestination } & (
  | { purpose: 'editor' | 'graph'; edit?: WorldEdit; review?: Review }
  | { purpose: 'processing'; edit?: never; command: ProcessingCommand }
)
export type AuthorResult = {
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
  native: { author(command: AuthorNativeCommand, revoked: Int32Array): unknown }
  value: AuthorCommand
  revoked: Int32Array
  allowed(): boolean
}

export function runAuthor(turn: AuthorTurn): Promise<AuthorResult> {
  return execute(turn)
}
