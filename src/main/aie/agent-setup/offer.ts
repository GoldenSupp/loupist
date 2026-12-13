import type { registerSetup } from './registration'

type LoadSetup = () => Promise<{ registerSetup: typeof registerSetup }>
let desktop: LoadSetup | undefined

// Only the desktop composition root can attach an approval surface to structured chat.
export function installDesktopSetup(load: LoadSetup) {
  desktop = load
}

export async function offerSetup(...args: Parameters<typeof registerSetup>) {
  if (!desktop) {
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
