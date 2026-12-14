import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { key, requireThat } from '../contract'
import type { Identity } from '../knowledge-boundary'
import { processingOwner, route } from './contract'
import { openJournal } from '../world/storage'

const hash = lazyZodSchema(() => z.string().regex(/^[a-f0-9]{64}$/))
const preference = lazyZodSchema(() =>
  z.strictObject({
    route,
    stamp: hash,
    configuration: hash
  })
)
const status = lazyZodSchema(() =>
  z.enum(['unknown', 'no_evidence', 'completed', 'failed', 'cancelled'])
)
const receipt = lazyZodSchema(() =>
  z.strictObject({
    requestId: z.uuidv4(),
    runId: z.uuidv4(),
    digest: hash,
    caller: hash,
    revision: hash,
    status,
    proposal: hash.optional()
  })
)
const command = lazyZodSchema(() =>
  z.discriminatedUnion('op', [
    z.strictObject({ op: z.literal('read') }),
    z.strictObject({
      op: z.literal('configure'),
      revision: hash,
      preference: preference.nullable()
    }),
    z.strictObject({
      op: z.literal('reserve'),
      revision: hash,
      requestId: z.uuidv4(),
      runId: z.uuidv4(),
      digest: hash
    }),
    z.strictObject({
      op: z.literal('finish'),
      revision: hash,
      runId: z.uuidv4(),
      status,
      proposal: hash.optional()
    })
  ])
)
const schema = lazyZodSchema(() =>
  z.strictObject({
    version: z.literal(1),
    owner: hash,
    generation: z.int().positive(),
    preference: preference.nullable(),
    receipts: z.array(receipt).max(1024)
  })
)
export type ProcessingCommand = z.infer<typeof command>
export type ProcessingSnapshot = {
  preference: z.infer<typeof preference> | null
  revision: string
  configuration: string
  last?: z.infer<typeof receipt>
}

function encode(state: z.infer<typeof schema>) {
  const bytes = Buffer.from(JSON.stringify(schema.parse(state)))
  return Buffer.concat([Buffer.from(key('processing.settings', bytes.toString())), bytes])
}

export async function processingTurn(
  directory: string,
  profile: string,
  actor: Identity,
  config: { scopeEpoch: string; configRevision: string },
  input: ProcessingCommand,
  verify: () => void,
  live: () => void
): Promise<ProcessingSnapshot> {
  const action = command.parse(input)
  const owner = processingOwner(profile, actor)
  const caller = key('processing.caller', actor)
  const configuration = key('processing.configuration', config)
  const journal = await openJournal(directory, owner)
  verify()
  const { before } = journal
  const state: z.infer<typeof schema> = before
    ? schema.parse(JSON.parse(before.subarray(64).toString()))
    : { version: 1, owner, generation: 1, preference: null, receipts: [] }
  const { receipts } = state
  requireThat(
    state.owner === owner &&
      (!before || encode(state).equals(before)) &&
      receipts.every((row) => (row.status === 'completed') === !!row.proposal) &&
      new Set(receipts.map((row) => row.requestId)).size === receipts.length &&
      new Set(receipts.map((row) => row.runId)).size === receipts.length,
    'unsupported'
  )
  const revision = () =>
    key('processing.preference', owner, state.generation, state.preference, configuration)
  if (action.op !== 'read') {
    requireThat(revision() === action.revision, 'stale')
    if (action.op === 'configure') {
      requireThat(!action.preference || action.preference.configuration === configuration, 'stale')
      state.generation++
      state.preference = action.preference
    } else {
      requireThat(state.preference?.configuration === configuration, 'stale')
      if (action.op === 'reserve') {
        const { requestId, runId, digest } = action
        requireThat(
          !receipts.some((row) => row.requestId === requestId || row.runId === runId),
          'conflict'
        )
        receipts.push({
          requestId,
          runId,
          digest,
          caller,
          revision: action.revision,
          status: 'unknown'
        })
      } else {
        const row = receipts.at(-1)
        requireThat(
          row &&
            row.revision === action.revision &&
            row.caller === caller &&
            row.runId === action.runId &&
            row.status === 'unknown',
          'stale'
        )
        requireThat((action.status === 'completed') === !!action.proposal, 'invalid')
        row.status = action.status
        if (action.proposal) {
          row.proposal = action.proposal
        }
      }
    }
    await journal.commit(encode(state), verify, live)
    verify()
  }
  const current = revision()
  const last = receipts.findLast((row) => row.caller === caller && row.revision === current)
  return { preference: state.preference, revision: current, configuration, last }
}
