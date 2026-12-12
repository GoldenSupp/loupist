import { z } from 'zod'
import { isOrcaSessionId } from '../agent-session/identity/orca-session-address'

export const id = z.string().regex(/^[a-zA-Z0-9_][a-zA-Z0-9_.:-]{0,127}$/)
export const time = z.int().nonnegative()
const session = z.string().refine(isOrcaSessionId)

const field = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/)
  .refine((name) => !Object.hasOwn(Object.prototype, name) && name !== 'prototype')
export const resultSchema = z
  .strictObject({
    type: z.literal('object'),
    additionalProperties: z.literal(false),
    required: z.array(field).min(1).max(32),
    properties: z.record(
      field,
      z.strictObject({
        type: z.enum(['string', 'boolean', 'integer', 'number'])
      })
    )
  })
  .refine(
    (s) =>
      new Set(s.required).size === s.required.length &&
      Object.keys(s.properties).length === s.required.length &&
      s.required.every((name) => Object.hasOwn(s.properties, name))
  )

const target = {
  version: z.literal(1),
  workspaceId: z.string().min(1).max(4096),
  sessionId: session
}
const call = {
  ...target,
  action: z.literal('call'),
  requestId: id,
  agent: id,
  input: z
    .string()
    .min(1)
    .max(8192)
    .refine((s) => s.trim().length > 0),
  queue: z.literal(true)
}
const run = { ...target, runId: id }
export const AieExecutionParams = z.union([
  z.strictObject({ ...call, mode: z.literal('dispatch') }),
  z.strictObject({
    ...call,
    mode: z.literal('result'),
    deadline: time,
    schemaVersion: z.literal(1),
    schema: resultSchema
  }),
  z.strictObject({ ...target, action: z.literal('show'), requestId: id }),
  z.strictObject({ ...run, action: z.enum(['show', 'results']) }),
  z.strictObject({ ...run, action: z.literal('wait'), timeoutMs: time.max(60000) }),
  z.strictObject({ ...run, action: z.literal('claim'), requestId: id }),
  z.strictObject({ ...run, action: z.literal('cancel'), requestId: id, revision: time.positive() })
])

export type ExecutionRequest = z.infer<typeof AieExecutionParams>
export type Call = Extract<ExecutionRequest, { action: 'call' }>
