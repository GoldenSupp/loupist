import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { validFieldLabel, type PortfolioTarget } from './desktop'

export const viewKeys = ['world', 'lens', 'custom'] as const
export const viewDesign = lazyZodSchema(() => {
  const choice = z.strictObject({
    enabled: z.boolean(),
    label: z.string().refine((s) => s === '' || validFieldLabel(s))
  })
  return z
    .strictObject({
      mode: z.enum(['configured', 'off']),
      world: choice,
      lens: choice,
      custom: choice
    })
    .refine(
      (design) =>
        design.mode !== 'off' ||
        viewKeys.every((view) => !design[view].enabled && !design[view].label)
    )
})
export type ViewDesign = z.infer<typeof viewDesign>

export function blankDesign(mode: ViewDesign['mode'] = 'configured'): ViewDesign {
  return {
    mode,
    world: { enabled: false, label: '' },
    lens: { enabled: false, label: '' },
    custom: { enabled: false, label: '' }
  }
}

export const settingsCommand = lazyZodSchema(() => {
  const base = z.int().nonnegative()
  return z.union([
    z.strictObject({ op: z.literal('read') }),
    z.strictObject({ op: z.literal('discard'), base }),
    z.strictObject({ op: z.enum(['save', 'draft']), base, design: viewDesign })
  ])
})
export type SettingsCommand = z.infer<typeof settingsCommand>
export type SettingsSnapshot = {
  schema: 1
  serial: number
  revision: number
  current: ViewDesign | null
  draft: ViewDesign | null
  draftBase: number | null
  draftBy: 'user' | 'agent' | null
}
export type SettingsResult = SettingsSnapshot | 'cancelled' | null
export type ViewSelector = Pick<PortfolioTarget, 'viewer' | 'owner' | 'kind'>
export type RegisteredViews = {
  revision: number
  mode: 'blank' | ViewDesign['mode']
  world: boolean
  lens: boolean
  custom: boolean
}

export function registeredViews({ revision, current }: SettingsSnapshot): RegisteredViews {
  return {
    revision,
    mode: current?.mode ?? 'blank',
    world: current?.world.enabled ?? false,
    lens: current?.lens.enabled ?? false,
    custom: current?.custom.enabled ?? false
  }
}

// The host supplies the scope, serial and separate read permission. A proposal has no commit verb.
export const agentViewProposal = lazyZodSchema(() =>
  z.strictObject({
    version: z.literal(1),
    base: z.int().nonnegative(),
    design: viewDesign
  })
)
