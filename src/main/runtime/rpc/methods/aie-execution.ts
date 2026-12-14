import { workspaceMethods } from '../../../loupist/rpc'
import { ChartParams } from '../../../../shared/rpc-contract/chart-params'
import { runChartRequest } from '../../../aie/chart-control'
import { InvestmentParams } from '../../../../shared/rpc-contract/investment-params'
import { runInvestmentRequest } from '../../../aie/watchlist-control'
import { AieExecutionParams } from '../../../../shared/rpc-contract/aie-execution-params'
import { executeNative } from '../../../aie/native-host'
import { defineMethod } from '../core'

export const AIE_EXECUTION_METHODS = [
  ...workspaceMethods,
  defineMethod({
    name: 'investment.chart',
    permission: 'workspace',
    share: 'not-shared',
    params: ChartParams,
    handler: async (request, ctx) => {
      if (
        ctx.plugin ||
        ctx.caller?.kind !== 'local-cli' ||
        (ctx.callerScope && ctx.callerScope.kind !== 'owner')
      ) {
        throw new Error('Local owner access required')
      }
      return runChartRequest(request)
    }
  }),
  defineMethod({
    name: 'investment.command',
    permission: 'workspace',
    share: 'not-shared',
    params: InvestmentParams,
    handler: async (request, ctx) => {
      if (
        ctx.plugin ||
        ctx.caller?.kind !== 'local-cli' ||
        (ctx.callerScope && ctx.callerScope.kind !== 'owner')
      ) {
        throw new Error('Local owner access required')
      }
      return runInvestmentRequest(request)
    }
  }),
  defineMethod({
    name: 'aie.execution',
    permission: 'workspace',
    share: 'not-shared',
    params: AieExecutionParams,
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
