import { randomUUID } from 'node:crypto'
import * as z from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { PortfolioTarget } from '../../../shared/portfolio/desktop'
import type { PortfolioView } from '../../../shared/portfolio/portfolio'
import type { SavedReply } from '../../../shared/portfolio/saved'
import { paperCommand } from './paper-book'
import { savedBook, proposeChange, savedScope, savedView, type SavedBook } from './saved-book'
import type { openSavedProfile } from './saved-profile'

const choice = lazyZodSchema(() => {
  const ids = { grantId: z.uuid(), reviewId: z.uuid() }
  return z.discriminatedUnion('action', [
    z.strictObject({ ...ids, action: z.literal('choices') }),
    z.strictObject({
      ...ids,
      action: z.literal('choose'),
      rowId: z.uuid(),
      revision: z.string().regex(/^[a-f0-9]{64}$/)
    })
  ])
})

const remove = lazyZodSchema(() =>
  z.strictObject({
    action: z.literal('remove'),
    grantId: z.uuid(),
    revision: z.int().positive(),
    positionId: z.uuid()
  })
)

type Profile = Awaited<ReturnType<typeof openSavedProfile>>
type Open = (target: PortfolioTarget, signal: AbortSignal, close: () => void) => Promise<Profile>

export type SavedObservation = {
  lifetime: AbortSignal
  committedAt: number
  destination: Profile['destination']
  directory: string
  scope: string
  revision: number
  previousRevision: number
  view: PortfolioView
  signal: AbortSignal
  current: () => boolean
  verifyHead: () => Promise<boolean>
}

type Lease = {
  observation?: AbortController
  scope: ReturnType<typeof savedScope>
  attempt: string
  close: () => void
  controller: AbortController
  busy: boolean
  delivery: string
  profile?: Profile
  book?: SavedBook
  pending?: ReturnType<typeof proposeChange>
}

export function createSavedChannel(
  open: Open,
  revoke: (id: string, attempt: string) => void,
  observe?: (observation: SavedObservation) => void
) {
  let active: Lease | undefined

  function start(target: PortfolioTarget, attempt: string): Lease {
    const scope = savedScope(target)
    const controller = new AbortController()
    function close() {
      if (!controller.signal.aborted) {
        if (active?.scope === scope) {
          active = undefined
        }
        controller.abort()
        revoke(scope.grantId, attempt)
      }
    }
    return {
      scope,
      attempt,
      close,
      controller,
      busy: false,
      delivery: ''
    }
  }

  async function request(raw: unknown, attempt?: unknown): Promise<SavedReply | null> {
    const parsed = paperCommand.safeParse(raw)
    const command = parsed.success
      ? parsed.data
      : (remove.safeParse(raw).data ?? choice.safeParse(raw).data)
    if (!command) {
      return null
    }
    if (command.action === 'open') {
      if (typeof attempt !== 'string' || !z.uuid().safeParse(attempt).success) {
        return null
      }
      active?.close()
      active = start(command.target, attempt)
    } else if (!active || command.grantId !== active.scope.grantId) {
      return null
    }
    const lease = active
    if (command.action === 'close') {
      lease.close()
      return null
    }
    if (lease.busy) {
      return null
    }
    lease.busy = true
    lease.delivery = ''
    try {
      if (command.action === 'open') {
        lease.profile = await open(command.target, lease.controller.signal, lease.close)
      }
      const profile = lease.profile
      if (active !== lease || !profile?.current()) {
        throw new Error('denied')
      }
      const pending = lease.pending
      lease.pending = undefined
      if (command.action === 'open' || command.action === 'read') {
        lease.book = await profile.run({ scope: profile.scope })
      } else if (command.action === 'choices' || command.action === 'choose') {
        if (
          !pending?.review.after ||
          pending.review.reviewId !== command.reviewId ||
          pending.review.selected ||
          !pending.operation.commit
        ) {
          throw new Error('stale')
        }
        const {
          review,
          operation: { commit }
        } = pending
        if (command.action === 'choices') {
          review.choices = await profile.listChoices()
        } else {
          const selected = review.choices?.find(
            (r) => r.rowId === command.rowId && r.selection.revision === command.revision
          )
          if (!selected) {
            throw new Error('denied')
          }
          const rows = commit.next.rows.map((row) =>
            row.revision === commit.next.revision ? { ...row, reference: selected } : row
          )
          commit.next = savedBook.parse({ ...commit.next, rows })
          review.selected = selected
          delete review.choices
        }
        review.reviewId = randomUUID()
        lease.pending = pending
      } else if (command.action === 'review' || command.action === 'remove') {
        if (pending || !lease.book) {
          throw new Error('stale')
        }
        lease.pending = proposeChange(lease.book, command, Date.now() * 1000)
      } else if (command.action === 'confirm' || command.action === 'discard') {
        if (!pending || pending.review.reviewId !== command.reviewId) {
          throw new Error('stale')
        }
        if (command.action === 'confirm') {
          lease.observation?.abort()
          lease.book = await profile.run(pending.operation)
          if (observe && active === lease && profile.current()) {
            const { revision } = lease.book
            const { directory, scope } = profile
            lease.observation = new AbortController()
            const signal = AbortSignal.any([lease.controller.signal, lease.observation.signal])
            const current = () =>
              !signal.aborted &&
              active === lease &&
              lease.book?.revision === revision &&
              profile.current()
            const verifyHead = async () => {
              try {
                return (
                  current() && (await profile.run({ scope })).revision === revision && current()
                )
              } catch {
                return false
              }
            }
            try {
              observe({
                lifetime: lease.controller.signal,
                committedAt: Date.now(),
                destination: profile.destination,
                scope,
                directory,
                revision,
                previousRevision: revision - 1,
                view: structuredClone(savedView(lease.scope, lease.book)),
                signal,
                current,
                verifyHead
              })
            } catch {
              lease.observation.abort()
            }
          }
        }
      }
      if (!lease.book || active !== lease || !profile.current()) {
        throw new Error('denied')
      }
      lease.delivery = randomUUID()
      return {
        view: savedView(lease.scope, lease.book),
        references: lease.book.rows.flatMap(({ positionId, reference }) =>
          reference ? [{ positionId, ...reference }] : []
        ),
        destination: profile.destination,
        review: lease.pending?.review ?? null,
        delivery: lease.delivery
      }
    } catch {
      lease.close()
      return null
    } finally {
      lease.busy = false
    }
  }

  return {
    request,
    close: () => active?.close(),
    cancel(attempt: unknown) {
      if (active && active.attempt === attempt) {
        active.close()
      }
    },
    verify(grantId: unknown, delivery: unknown) {
      return (
        !!active &&
        !active.busy &&
        active.scope.grantId === grantId &&
        active.delivery === delivery &&
        active.profile?.current() === true
      )
    }
  }
}
