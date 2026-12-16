import type { Bot } from '../../../../shared/bot-types'
import { botOfHomeWorkspace } from '../../../../shared/bots/bot-homes'
import { botOfCaller } from '../../../bots/bot-of-caller'
import { botOfSession } from '../../../bots/bot-session-tabs'
import { sessionCallerOf } from '../../orchestration/addressing/orchestration-caller-identity'
import { InvalidArgumentError, type RpcContext } from '../core'

/** Chats may name another bot. Memory and tools stay with the bot whose chat made the request. */
export function namedOrCallerBot(
  params: { botId?: string; callerSessionId?: string },
  context: Pick<RpcContext, 'runtime' | 'pairedDeviceId' | 'orchestrationCaller'>,
  ownOnly?: 'memory' | 'tools'
): { bot: Bot; caller: string | undefined; callerBot: Bot | null } {
  const { runtime } = context
  runtime.bots.assertEnabled()
  const local = context.pairedDeviceId === undefined
  const session = ownOnly && local ? sessionCallerOf(context.orchestrationCaller) : undefined
  if (session && params.callerSessionId && params.callerSessionId !== session.sessionId) {
    throw new InvalidArgumentError('The calling chat does not match this session.')
  }
  const caller = local ? (session?.sessionId ?? params.callerSessionId) : undefined
  let callerBot: Bot | null = null
  if (caller) {
    callerBot = ownOnly
      ? (botOfHomeWorkspace(runtime.bots.list(), session?.workspaceId) ??
        botOfCaller(runtime, caller, context.pairedDeviceId))
      : botOfSession(runtime.bots, caller)
  }
  if (ownOnly && callerBot && params.botId && params.botId !== callerBot.id) {
    throw new InvalidArgumentError(`A bot can only manage its own ${ownOnly}.`)
  }
  const bot = params.botId
    ? runtime.bots.list().find((entry) => entry.id === params.botId)
    : callerBot
  if (!bot) {
    throw new InvalidArgumentError(
      params.botId ? 'bot_not_found' : 'Name the bot with --bot, or run this from the bot’s chat.'
    )
  }
  return { bot, caller, callerBot }
}
