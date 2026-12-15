import { ChartParams } from '../../shared/rpc-contract/chart-params'
import { parseOrcaSessionAddress } from '../../shared/agent-session/identity/orca-session-address'
import { getOptionalStringFlag, getRequiredStringFlag } from '../arguments/flags'
import { resolveCurrentWorktreeSelector } from '../workspace-selection/workspace-selector'
import { writeStdoutLine } from '../output/stdout-line'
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
async function* input(lines: boolean) {
  if (process.stdin.isTTY) {
    invalid('Pipe JSON to stdin')
  }
  let pending = ''
  process.stdin.setEncoding('utf8')
  const limit = lines ? 65536 : 2 * 1024 * 1024
  for await (const chunk of process.stdin) {
    pending += chunk
    if (lines) {
      let end = pending.indexOf('\n')
      while (end >= 0) {
        if (end > limit) {
          invalid('Frame too large')
        }
        const line = pending.slice(0, end).trim()
        pending = pending.slice(end + 1)
        if (line) {
          yield decode(line)
        }
        end = pending.indexOf('\n')
      }
    }
    if (pending.length > limit) {
      invalid('Chart input too large')
    }
  }
  if (pending.trim()) {
    yield decode(pending)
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
      invalid('Specify --object <symbol>')
    }
    const send = async (command: unknown) => {
      const parsed = ChartParams.safeParse({ selector, objectId, command })
      if (!parsed.success) {
        invalid(parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join(', '))
      }
      const result = await client.call('investment.chart', parsed.data)
      writeStdoutLine(JSON.stringify(result, null, json ? undefined : 2))
      return result.result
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
        for await (const value of input(false)) {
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
        for await (const line of input(true)) {
          const frames = Array.isArray(line) ? line : [line]
          const result = await send({ action, seq, streamId, frames })
          if (
            result &&
            typeof result === 'object' &&
            'feed' in result &&
            result.feed &&
            typeof result.feed === 'object' &&
            'seq' in result.feed &&
            result.feed.seq !== seq
          ) {
            invalid('Gap. Resume after the acknowledged sequence.')
          }
          seq++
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
