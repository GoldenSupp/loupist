// Which bot a bots.tools.* call is about, and whether its caller may change that bot's tools.
import type { Bot } from '../../../../shared/bot-types'
import type { BotToolsTargetParams } from '../../../../shared/rpc-contract/bots-tools-params'
import { sessionCallerOf } from '../../orchestration/addressing/orchestration-caller-identity'
import { InvalidArgumentError, type RpcContext } from '../core'
import { namedOrCallerBot } from './bots-caller-bot'

/** A bot chat can only manage its own tools. An owner's terminal or paired client names the bot. */
export function targetBot(params: BotToolsTargetParams, context: RpcContext): Bot {
  return namedOrCallerBot(params, context, 'tools').bot
}

/** A look-around run only reads, so it changes no tools. */
export function refuseFromLook(params: BotToolsTargetParams, context: RpcContext): void {
  const caller =
    context.pairedDeviceId === undefined
      ? (sessionCallerOf(context.orchestrationCaller)?.sessionId ?? params.callerSessionId)
      : undefined
  if (caller && context.runtime.lookAround.botOfLook(caller)) {
    throw new InvalidArgumentError('Looking around can only read.')
  }
}
