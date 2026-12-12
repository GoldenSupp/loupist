import { expect, it } from 'vitest'
import type { AgentJournalItemBody } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import { ClaudeKeptAgentQuery } from '../../relay/claude-kept-agent-query'
import {
  ClaudeControlRequestError,
  createClaudeControlSurface,
  QUERY_CLOSED_MESSAGE
} from '../../sdk-transport/claude-agent-sdk-control-requests'
import type { ClaudeSession } from '../claude-structured-session-state'
import {
  cancelClaudeTurn,
  interruptClaudeTurnOnly
} from '../turns/claude-structured-control-actions'
import { ClaudeJournalPrompts } from './claude-structured-journal-prompts'

/** One open Claude approval card and the cancellation cause its row ends with. */
function openCard() {
  const written: AgentJournalItemBody[] = []
  const prompts = new ClaudeJournalPrompts({
    sink: {
      appendItem: (_identity, body) => written.push(body),
      appendTombstone: () => {},
      publish: () => {}
    },
    turnScope: () => ({ kind: 'thread' })
  })
  prompts.handle({
    type: 'prompt',
    sessionId: 's',
    prompt: {
      requestId: 'r',
      promptKey: 'r',
      toolUseId: 'tool',
      toolName: 'Bash',
      kind: 'approval',
      input: { command: 'ls' },
      suggestions: [],
      questionIds: [],
      settle: () => {}
    }
  })
  const cause = () => {
    const body = written.at(-1)
    return body?.kind === 'approval' && body.resolution.state === 'cancelled'
      ? body.resolution.cancelCause
      : null
  }
  return { prompts, cause }
}

function cardSession(
  prompts: ClaudeJournalPrompts,
  connection: Pick<ClaudeSession['connection'], 'interrupt'>
): ClaudeSession {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this fixture supplies the session fields the two interrupt paths read.
  return {
    fence: 1,
    capabilities: [],
    dispatchWaiters: [],
    retiredDispatchWaiters: [],
    translator: { journalPrompts: prompts, currentTurnId: 'turn' },
    connection
  } as unknown as ClaudeSession
}

/** Stops the card's turn; Claude drops the card while the interrupt runs, as it does for a Stop. */
async function stopTurn(prompts: ClaudeJournalPrompts, refused = false): Promise<void> {
  const session = cardSession(prompts, {
    interrupt: async () => {
      if (refused) {
        throw new ClaudeControlRequestError('interrupt', 'not running')
      }
      prompts.cancel('r')
      return undefined
    }
  })
  await cancelClaudeTurn(session, 2_000)
}

function keptSession(prompts: ClaudeJournalPrompts, error: string | null) {
  const query: ClaudeKeptAgentQuery = new ClaudeKeptAgentQuery(async (line) => {
    if (error === null) {
      query.close()
      return
    }
    const request: { request_id: string } = JSON.parse(line)
    query.observe({
      type: 'control_response',
      response: { subtype: 'error', request_id: request.request_id, error }
    })
  }, {})
  return cardSession(prompts, createClaudeControlSurface(query))
}

it("records an aborted SDK request as aborted: Orca can't tell a withdrawal from a Stop or exit", () => {
  const card = openCard()
  card.prompts.cancel('r')
  expect(card.cause()).toBe('aborted')
})

it('records that the agent ended for a request the SDK dropped as its output ended', () => {
  const card = openCard()
  card.prompts.cancel('r', true)
  expect(card.cause()).toBe('agentEnded')
})

it("records that the turn ended for a card Claude dropped on Orca's Stop", async () => {
  const card = openCard()
  await stopTurn(card.prompts)
  expect(card.cause()).toBe('turnEnded')
})

it('keeps a card aborted when Claude refused the Stop and dropped the card later', async () => {
  const card = openCard()
  await stopTurn(card.prompts, true)
  card.prompts.cancel('r')
  expect(card.cause()).toBe('aborted')
})

it('keeps the Chat Stop mark on query closure and on a reply with the same text', async () => {
  for (const capabilities of [[], ['interrupt_cancel_queued_v1']]) {
    for (const error of [QUERY_CLOSED_MESSAGE, null]) {
      const card = openCard()
      const session = keptSession(card.prompts, error)
      session.capabilities = capabilities
      await expect(cancelClaudeTurn(session, 2_000)).rejects.toThrow(QUERY_CLOSED_MESSAGE)
      card.prompts.cancel('r')
      expect(card.cause()).toBe('turnEnded')
    }
  }
})

it('distinguishes a matched refusal from closure only for a turn requesting evidence', async () => {
  const interrupt = (error: string | null, captureRefusal: boolean) =>
    interruptClaudeTurnOnly(
      { sessionId: 's', turnId: 'turn', fence: 1, captureRefusal },
      new Map([['s', keptSession(openCard().prompts, error)]])
    )
  await expect(interrupt(QUERY_CLOSED_MESSAGE, false)).rejects.toThrow(QUERY_CLOSED_MESSAGE)
  await expect(interrupt(null, true)).rejects.toThrow(QUERY_CLOSED_MESSAGE)
  for (const error of [QUERY_CLOSED_MESSAGE, 'refused']) {
    await expect(interrupt(error, true)).resolves.toMatchObject({
      cancelled: false,
      refusal: { rejectedTurnId: 'turn' }
    })
  }
})
