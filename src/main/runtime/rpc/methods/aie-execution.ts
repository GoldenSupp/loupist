import { AieExecutionParams } from '../../../../shared/rpc-contract/aie-execution-params'
import { executeNative } from '../../../aie/native-host'
import { defineMethod } from '../core'

export const AIE_EXECUTION_METHODS = [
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
        throw new Error(`AIE execution ${reason}`)
      }
    }
  })
]
