// Defined only by the packaged Mac build. No runtime environment override.
declare const LOUPIST_MAC_LOCAL: boolean
export const macLocalBuild = typeof LOUPIST_MAC_LOCAL === 'boolean' && LOUPIST_MAC_LOCAL
export const macLocalQa = macLocalBuild && process.env.ORCA_BACKGROUND_LAUNCH === '1'

export const macLocalId = 'ai.loupist.aie.local'
export const macLocalName = 'Loupist AIE Local'
