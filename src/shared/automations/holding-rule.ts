import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { PAPER_POSITION_LIMIT } from '../portfolio/desktop'

export const holdingRule = lazyZodSchema(() =>
  z.strictObject({
    mode: z.enum(['program', 'chat', 'continue', 'notify']),
    minimum: z.int().min(1).max(PAPER_POSITION_LIMIT),
    holdSeconds: z.int().min(0).max(86400),
    suppressSeconds: z.int().min(0).max(86400)
  })
)

export type HoldingRule = z.infer<typeof holdingRule>
export type HoldingControl =
  | { action: 'status' | 'pause' | 'stop' }
  | { action: 'stage'; rule: HoldingRule }
export type HoldingStatus =
  | 'unsupported'
  | 'offline'
  | 'stopped'
  | 'paused'
  | 'waiting'
  | 'review'
  | 'armed'
  | 'holding'
  | 'suppressed'
  | 'submitted'
  | 'notified'
  | 'verified'
  | 'gap'
  | 'late'
  | 'uncertain'
  | 'refused'
