import { isDeepStrictEqual as same } from 'node:util'
import { requireThat } from './contract'
import type { Begin, KnowledgeResult, Permission } from './knowledge-operations'
import { runAuthor, type AuthorTurn } from './world/operation'

export async function authorTurn(
  directory: string,
  profileId: string,
  begin: Begin,
  owner: AuthorTurn['native'],
  allowed: (permission: Permission) => boolean
): Promise<KnowledgeResult> {
  const { operation, identity, revoked } = begin
  requireThat(operation.kind === 'author' && identity.actor === 'user', 'denied')
  const { value } = operation
  const { edit } = value
  const live = () =>
    Atomics.load(revoked, 0) === 0 && allowed({ kind: 'author' }) && Atomics.load(revoked, 0) === 0
  requireThat(
    (value.purpose === 'editor' ||
      ((value.purpose === 'graph' || value.purpose === 'processing') && edit === undefined)) &&
      live(),
    'denied'
  )
  const answer = await runAuthor({
    directory,
    profileId,
    identity,
    value,
    revoked,
    allowed: live,
    native: {
      author(command, word) {
        requireThat(
          word === revoked &&
            command.op === 'author' &&
            command.version === 1 &&
            same(command.identity, identity) &&
            live(),
          'denied'
        )
        if (command.action === 'capture') {
          requireThat(
            value.purpose === 'editor' &&
              edit?.op === 'save' &&
              edit.reviewed === true &&
              command.restricted === (value.restricted === true) &&
              command.source === edit.source &&
              command.selection.start === Buffer.byteLength(edit.source.slice(0, edit.start)) &&
              command.selection.end === Buffer.byteLength(edit.source.slice(0, edit.end)),
            'denied'
          )
        } else if (command.action === 'journal') {
          const { operation, view } = command.request
          requireThat(
            view === value.scope.view &&
              value.purpose !== 'processing' &&
              (operation.kind === 'manifest' ||
                operation.kind === 'page' ||
                (operation.kind === 'query' &&
                  value.purpose === 'graph' &&
                  view === 'world' &&
                  same(value.retrieval, {
                    request: operation.request,
                    desktop: operation.desktop
                  })) ||
                operation.kind === 'import' ||
                (operation.kind === 'structured'
                  ? value.purpose === 'editor' &&
                    !!value.structured &&
                    same(operation.input, value.structured.input) &&
                    (!operation.approval ||
                      (!!value.structured.review &&
                        operation.approval.review === value.structured.review))
                  : operation.kind === 'transition'
                    ? value.purpose === 'editor' &&
                      typeof value.transition === 'object' &&
                      value.transition.review === operation.review
                    : operation.kind !== 'query' &&
                      value.purpose === 'editor' &&
                      edit &&
                      (operation.kind === 'reserve'
                        ? edit.op === 'save' && operation.requestId === edit.requestId
                        : same(operation.change.edit, JSON.parse(JSON.stringify(edit)))))),
            'denied'
          )
        } else {
          requireThat(command.action === 'inspect' || command.action === 'verify', 'denied')
        }
        const result = owner.author(command, word)
        requireThat(live(), 'denied')
        return result
      }
    }
  })
  requireThat(
    live() && (value.purpose === 'editor' || (!answer.receipt && answer.revisions.length === 0)),
    'denied'
  )
  return { kind: 'author', value: answer }
}
