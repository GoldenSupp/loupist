import { randomUUID } from 'node:crypto'
import * as z from 'zod'
import { isAgentSessionId } from '../../../shared/agent-session/identity/agent-session-id'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { PAPER_POSITION_LIMIT } from '../../../shared/portfolio/desktop'
import type {
  PortfolioReply,
  PortfolioRequest,
  PortfolioTarget
} from '../../../shared/portfolio/desktop'
import type { PortfolioScope } from '../../../shared/portfolio/portfolio'
import { createConversationPortfolio } from './conversation-portfolio'

export const paperCommand = lazyZodSchema(() => {
  const id = z.string().min(1).max(2048)
  const grantId = z.uuid()
  const field = z
    .string()
    .max(160)
    .refine(
      (text) =>
        text.trim().length > 0 &&
        text === text.trim() &&
        text.isWellFormed() &&
        !/[\p{Cc}\p{Cf}]/u.test(text)
    )
  return z.discriminatedUnion('action', [
    z.strictObject({
      action: z.literal('open'),
      target: z.strictObject({
        paneTabId: id,
        sessionTabId: id,
        sessionId: id.refine(isAgentSessionId),
        agent: id,
        workspace: id,
        viewer: id,
        kind: z.enum(['project', 'bot']),
        owner: id,
        instance: id.optional()
      })
    }),
    z.strictObject({ action: z.enum(['close', 'read']), grantId }),
    z.strictObject({
      action: z.literal('review'),
      grantId,
      revision: z.int().nonnegative(),
      entry: z.strictObject({
        name: field,
        unit: field,
        replaceId: z.uuid().optional(),
        quantity: z
          .string()
          .max(130)
          .regex(/^-?[0-9]+(?:\.[0-9]+)?$/)
          .refine((s) => s.replace(/[-.]/g, '').length <= 128)
      })
    }),
    z.strictObject({ action: z.enum(['confirm', 'discard']), grantId, reviewId: z.uuid() })
  ])
})

type Command = Exclude<PortfolioRequest, { action: 'open' }>

export function openPaperBook(
  target: PortfolioTarget,
  current: () => boolean,
  signal: AbortSignal
) {
  const { paneTabId, sessionTabId, agent, ...identity } = target
  const scope: PortfolioScope = {
    ...identity,
    host: 'local',
    mode: 'paper',
    origin: 'conversation',
    accountId: null,
    sourceId: 'local-entry',
    routeId: 'desktop',
    grantId: randomUUID(),
    stream: randomUUID()
  }
  const grant = { scope, signal }
  const now = () => Date.now() * 1000
  const book = createConversationPortfolio(
    grant,
    () =>
      current()
        ? {
            grant,
            catalogHost: 'local',
            paneTabId,
            sessionTabId,
            source: scope,
            session: {
              viewer: scope.viewer,
              kind: scope.kind,
              owner: scope.owner,
              instance: scope.instance,
              contentType: 'agent-session',
              agentSessionAgent: agent,
              entityId: scope.sessionId,
              executionHostId: 'local',
              worktreeId: scope.workspace
            }
          }
        : null,
    now
  )
  if (!book) {
    return null
  }
  const { source, begin } = book
  let reviewId: string | null = null

  function run(command: Command): PortfolioReply | null {
    if (command.grantId !== scope.grantId) {
      return null
    }
    if (command.action === 'close') {
      source.close()
      return null
    }
    const before = source.getSnapshot()
    if (!before) {
      source.close()
      return null
    }
    if (command.action === 'review') {
      const { revision, entry } = command
      const { name, quantity, unit, replaceId } = entry
      const { head, positions } = before.view
      if (
        revision !== (head?.revision ?? 0) ||
        (replaceId
          ? !positions.some(({ holding }) => holding.positionId === replaceId)
          : positions.length >= PAPER_POSITION_LIMIT)
      ) {
        return null
      }
      reviewId = randomUUID()
      begin()({
        object: {
          sourceId: scope.sourceId,
          objectId: randomUUID(),
          revision: '1',
          representation: 'manual'
        },
        observedUs: now(),
        baseRevision: revision,
        intent: 'current',
        text: [name, quantity, unit].join('\n'),
        holdings: [
          {
            positionId: replaceId ?? randomUUID(),
            assetId: null,
            name,
            unit,
            quantity: { value: quantity, scale: quantity.split('.')[1]?.length ?? 0 },
            market: null,
            currency: null,
            valuation: null
          }
        ]
      })
    } else if (command.action === 'confirm' || command.action === 'discard') {
      if (!before.proposal || command.reviewId !== reviewId) {
        return null
      }
      reviewId = null
      before.proposal.decide(command.action)
    }
    const after = source.getSnapshot()
    if (!after) {
      source.close()
      return null
    }
    const { view, proposal, outcome } = after
    return {
      view,
      outcome,
      proposal:
        command.action === 'review' && proposal && reviewId
          ? { reviewId, sequence: proposal.sequence, statement: proposal.statement }
          : null
    }
  }

  return { source, run }
}
