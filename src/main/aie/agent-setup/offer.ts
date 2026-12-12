import type { registerSetup } from './registration'

declare const LOUPIST_MAC_LOCAL: boolean

type LoadSetup = () => Promise<{ registerSetup: typeof registerSetup }>
let desktop: LoadSetup | undefined

// Only the desktop composition root can attach an approval surface to structured chat.
export function installDesktopSetup(load: LoadSetup) {
  desktop = load
}

export async function offerSetup(...args: Parameters<typeof registerSetup>) {
  if (typeof LOUPIST_MAC_LOCAL !== 'boolean' || !LOUPIST_MAC_LOCAL || !desktop) {
    return undefined
  }
  try {
    const { registerSetup } = await desktop()
    return registerSetup(...args)
  } catch {
    // A missing ownership proof or unavailable form must not block ordinary chat.
    return undefined
  }
}
