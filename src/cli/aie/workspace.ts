import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { boundedInput } from '../../shared/loupist/input'
import { PortfolioParams, KnowledgeParams } from '../../shared/rpc-contract/loupist-params'
import { getOptionalStringFlag } from '../arguments/flags'
import { resolveCurrentWorktreeSelector } from '../workspace-selection/workspace-selector'
import { workspaceCommands } from '../specs/loupist'
import type { CommandHandler } from '../dispatch/dispatch'
import { RuntimeClientError } from '../runtime/connection/types'

function invalid(): never {
  throw new RuntimeClientError(
    'invalid_argument',
    'Check the workspace, command flags and UTF-8 input.'
  )
}
function handler(path: string[]): CommandHandler {
  return async ({ client, flags, cwd, json }) => {
    const [group, action, verb] =
      path[0] === 'world' || path[0] === 'lens' ? ['knowledge', ...path] : path
    const flag = (key: string) => getOptionalStringFlag(flags, key)
    const workspace = flag('workspace')
    const selector = workspace
      ? workspace.startsWith('id:')
        ? workspace
        : `id:${workspace}`
      : await resolveCurrentWorktreeSelector(cwd, client)
    const streaming = action === 'stream'
    const stdin =
      streaming ||
      ['propose', 'ingest'].includes(action) ||
      verb === 'propose' ||
      verb === 'extract'
    const num = (key: string) => (flag(key) === undefined ? undefined : Number(flag(key)))
    let count = 0
    const submit = async (input?: string) => {
      const base = flag('request-id')
      const requestId = base ? (streaming ? `${base}-${count}` : base) : randomUUID()
      const params = { selector, requestId, action }
      count++
      let result
      if (group === 'portfolio') {
        let frame: unknown
        if (input) {
          try {
            frame = JSON.parse(input)
          } catch {
            invalid()
          }
        }
        const parsed = PortfolioParams.safeParse({
          ...params,
          ...(action === 'list'
            ? { book: flag('book'), pending: flags.has('pending') }
            : action === 'undo'
              ? { book: flag('book'), expectedRevision: num('expected-revision') }
              : action === 'apply'
                ? { proposalId: flag('proposal-id'), expectedRevision: num('expected-revision') }
                : action === 'discard'
                  ? { proposalId: flag('proposal-id') }
                  : { frame })
        })
        if (!parsed.success) {
          invalid()
        }
        result = await client.call('investment.portfolio', parsed.data)
      } else {
        const args = Object.fromEntries(
          ['ref', 'agent', 'model', 'revision', 'lines', 'query', 'source', 'preset'].flatMap(
            (key) => (flag(key) ? [[key, flag(key)]] : [])
          )
        )
        const parsed = KnowledgeParams.safeParse({
          ...params,
          ...args,
          ...(verb
            ? { verb, input, expectedRevision: num('expected-revision') }
            : flags.has('cursor')
              ? { cursor: num('cursor') }
              : {})
        })
        if (!parsed.success) {
          invalid()
        }
        result = await client.call('investment.knowledge', parsed.data)
      }
      if (
        !process.stdout.write(
          `${JSON.stringify(result, null, json || streaming ? undefined : 2)}\n`
        )
      ) {
        await once(process.stdout, 'drain')
      }
      return result.result
    }
    if (!stdin) {
      await submit()
      return
    }
    if (process.stdin.isTTY) {
      invalid()
    }
    for await (const line of boundedInput(process.stdin, streaming)) {
      const response = await submit(line)
      if (
        streaming &&
        (!response ||
          typeof response !== 'object' ||
          !('status' in response) ||
          response.status !== 'committed')
      ) {
        break
      }
    }
    if (!count) {
      invalid()
    }
  }
}
export const workspaceHandlers = Object.fromEntries(
  workspaceCommands.map(({ path }) => [path.join(' '), handler(path)])
)
