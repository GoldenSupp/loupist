import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { id, time } from '../../shared/rpc-contract/loupist-execution-params'
import type { Principal } from './contract'

// #132 owns reference resolution, preview, user confirmation, revision checks and publication.
export const setupDraft = lazyZodSchema(() =>
  z.strictObject({
    version: z.literal(1),
    requestId: id,
    vaultId: id,
    base: time,
    worldRef: id,
    lensRef: id
  })
)
export type KnowledgeSetupPort = {
  stage(principal: Principal, draft: z.infer<typeof setupDraft>): Promise<{ draftId: string }>
}
