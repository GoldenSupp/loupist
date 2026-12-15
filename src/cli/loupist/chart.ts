import { ChartParams } from '../../shared/rpc-contract/chart-params'
import { parseOrcaSessionAddress } from '../../shared/agent-session/identity/orca-session-address'
import { getOptionalStringFlag, getRequiredStringFlag } from '../arguments/flags'
import { resolveCurrentWorktreeSelector } from '../workspace-selection/workspace-selector'
import { once } from 'node:events'
import { readStdin } from './input'
import { RuntimeClientError } from '../runtime/connection/types'
import { chartFlags } from '../specs/loupist-investment'
import type { CommandHandler } from '../dispatch/dispatch'

function invalid(message: string): never {
  throw new RuntimeClientError('invalid_argument', message)
}
function decode(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return invalid('Invalid chart JSON')
  }
}
function handler(action: string): CommandHandler {
  return async ({ client, cwd, flags, json }) => {
    const flag = (name: string) => getOptionalStringFlag(flags, name)
    const workspace = flag('workspace')
    const selector = workspace
      ? workspace.startsWith('id:')
        ? workspace
        : `id:${workspace}`
      : await resolveCurrentWorktreeSelector(cwd, client)
    const objectId = flag('object') ?? (action === 'list' ? 'list' : undefined)
    if (!objectId) {
      invalid('Specify --object <id> from chart list or the exact chartId from watchlist list.')
    }
    const send = async (command: unknown) => {
      const parsed = ChartParams.safeParse({ selector, objectId, command })
      if (!parsed.success) {
        invalid(parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join(', '))
      }
      const result = await client.call('investment.chart', parsed.data)
      if (parsed.data.command.action === 'stream') {
        const { seq } = parsed.data.command
        const receipt = result.result
        const feed =
          receipt && typeof receipt === 'object' && 'feed' in receipt ? receipt.feed : null
        if (!feed || typeof feed !== 'object' || !('seq' in feed) || typeof feed.seq !== 'number') {
          invalid('Missing chart sequence. Read the chart before resuming.')
        }
        // Do not acknowledge a rejected batch before the CLI prints its error.
        if (feed.seq !== seq) {
          throw new RuntimeClientError(
            'invalid_argument',
            `Sequence gap. Resume at ${feed.seq + 1}.`,
            {
              acknowledgedSequence: feed.seq,
              expectedSequence: feed.seq + 1,
              receivedSequence: seq
            }
          )
        }
      }
      if (
        !process.stdout.write(
          `${JSON.stringify(result, null, json || action === 'stream' ? undefined : 2)}\n`
        )
      ) {
        await once(process.stdout, 'drain')
      }
    }
    const revision = flag('revision') === 'latest' ? undefined : flag('revision')
    switch (action) {
      case 'open': {
        const session = flag('session')
        await send({
          action,
          revision,
          sessionId: session ? (parseOrcaSessionAddress(session) ?? session) : undefined
        })
        break
      }
      case 'read-selection':
        await send({ action, revision })
        break
      case 'timeframe':
        await send({ action, tf: flag('tf') })
        break
      case 'indicator':
        if (Boolean(flag('add')) === Boolean(flag('remove'))) {
          invalid('Specify --add or --remove')
        }
        await send({ action, study: flag('add') ?? flag('remove'), enabled: !!flag('add') })
        break
      case 'zone':
      case 'mark':
      case 'draw': {
        const eventDate = flag('event-date')
        const kind = action === 'zone' ? 'zone' : flag('kind')
        await send({
          action: 'draw',
          kind,
          points: decode(getRequiredStringFlag(flags, 'points')),
          text: flag('text'),
          event: eventDate
            ? { eventDate, publishedAt: flag('published-at') ?? null, text: flag('text') ?? kind }
            : undefined
        })
        break
      }
      case 'load':
        for await (const text of readStdin('json', 2 * 1024 * 1024)) {
          const value = decode(text)
          const data = value && typeof value === 'object' && 'bars' in value ? value : undefined
          await send({
            action,
            tf: flag('tf') ?? '1D',
            bars: data?.bars ?? value,
            source: flag('source') ?? 'Local JSON',
            events: data && 'events' in data ? data.events : undefined
          })
          return
        }
        invalid('Expected JSON bars')
        break
      case 'stream': {
        const streamId = getRequiredStringFlag(flags, 'stream-id')
        let seq = Number(flag('seq') ?? 1)
        let received = false
        for await (const text of readStdin('jsonl', 65536)) {
          const line = decode(text)
          const frames = Array.isArray(line) ? line : [line]
          await send({ action, seq, streamId, frames })
          received = true
          seq++
        }
        if (!received) {
          invalid('Pipe at least one chart frame to stdin.')
        }
        break
      }
      default:
        await send({ action })
    }
  }
}
export const chartHandlers = Object.fromEntries(
  Object.keys(chartFlags).map((name) => [`chart ${name}`, handler(name)])
)
