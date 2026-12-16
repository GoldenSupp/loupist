import { workspaceMethods } from '../../../loupist/rpc'
import { ChartParams } from '../../../../shared/rpc-contract/chart-params'
import { runChartRequest } from '../../../loupist/chart-control'
import { InvestmentParams } from '../../../../shared/rpc-contract/investment-params'
import { runInvestmentRequest } from '../../../loupist/watchlist-control'
import { LoupistExecutionParams } from '../../../../shared/rpc-contract/loupist-execution-params'
import { executeNative } from '../../../loupist/native-host'
import { botOfHomeWorkspace } from '../../../../shared/bots/bot-homes'
import { defineMethod, type RpcContext } from '../core'

function requireLocalAssetAccess(ctx: RpcContext, selector?: string) {
  const caller = ctx.orchestrationCaller
  if (
    ctx.plugin ||
    ctx.caller?.kind !== 'local-cli' ||
    (ctx.callerScope && ctx.callerScope.kind !== 'owner') ||
    caller?.kind === 'peer' ||
    (caller && !caller.verifiedLaunch)
  ) {
    throw new Error('Local owner access required')
  }
  if (
    !caller ||
    !selector ||
    selector === caller.workspaceId ||
    selector === `id:${caller.workspaceId}`
  ) {
    return
  }
  if (
    ctx.runtime.bots.enabled() &&
    botOfHomeWorkspace(ctx.runtime.bots.list(), caller.workspaceId)
  ) {
    throw new Error('Use this bot’s own workspace for charts and watchlists.')
  }
}

export const LOUPIST_EXECUTION_METHODS = [
  ...workspaceMethods,
  defineMethod({
    name: 'investment.chart',
    permission: 'workspace',
    share: 'not-shared',
    params: ChartParams,
    handler: async (request, ctx) => {
      requireLocalAssetAccess(ctx, request.selector)
      return runChartRequest(request)
    }
  }),
  defineMethod({
    name: 'investment.command',
    permission: 'workspace',
    share: 'not-shared',
    params: InvestmentParams,
    handler: async (request, ctx) => {
      requireLocalAssetAccess(ctx, 'selector' in request ? request.selector : undefined)
      return runInvestmentRequest(request)
    }
  }),
  defineMethod({
    name: 'loupist.execution',
    permission: 'workspace',
    share: 'not-shared',
    params: LoupistExecutionParams,
    handler: async (request, ctx) => {
      try {
        return await executeNative(ctx, request)
      } catch (error) {
        const safe = [
          'denied',
          'conflict',
          'stale',
          'not_cancellable',
          'expired',
          'unavailable',
          'unverified',
          'mismatch'
        ]
        const reason =
          error instanceof Error && safe.includes(error.message) ? error.message : 'unavailable'
        throw new Error(`Loupist execution ${reason}`)
      }
    }
  })
]
