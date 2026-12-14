import {
  PortfolioParams,
  KnowledgeParams,
  type PortfolioRequest,
  type KnowledgeRequest
} from '../../shared/rpc-contract/loupist-params'
import { ProgramParams, type ProgramRequest } from '../../shared/rpc-contract/program-params'
import { defineMethod, type RpcContext } from '../runtime/rpc/core'

type Service = (
  request: KnowledgeRequest | PortfolioRequest | ProgramRequest,
  ctx: RpcContext
) => Promise<unknown>
let service: Service | undefined
export function registerWorkspaceService(run: Service) {
  if (service) {
    throw new Error('Workspace service already registered')
  }
  service = run
  return () => {
    if (service === run) {
      service = undefined
    }
  }
}
const local: Service = async (request, ctx) => {
  if (
    ctx.plugin ||
    ctx.caller?.kind !== 'local-cli' ||
    (ctx.callerScope && ctx.callerScope.kind !== 'owner') ||
    ctx.orchestrationCaller?.kind === 'peer'
  ) {
    throw new Error('denied')
  }
  if (!service) {
    throw new Error('unsupported_host')
  }
  return service(request, ctx)
}
export const workspaceMethods = [
  defineMethod({
    name: 'investment.programs',
    permission: 'workspace',
    share: 'not-shared',
    params: ProgramParams,
    handler: local
  }),
  defineMethod({
    name: 'investment.portfolio',
    permission: 'workspace',
    share: 'not-shared',
    params: PortfolioParams,
    handler: local
  }),
  defineMethod({
    name: 'investment.knowledge',
    permission: 'workspace',
    share: 'not-shared',
    params: KnowledgeParams,
    handler: local
  })
]
