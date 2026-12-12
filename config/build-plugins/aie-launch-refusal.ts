import product from '../../src/shared/app-lifecycle/identity/aie-product.json'
import { createInheritedOrcaIdentityDropBanner } from './inherited-orca-identity-banner'

// No require or throw here: the fatal logger and compile cache both run before source guards.
export function createAieDisabledEntry(): string {
  if (product.nativeLaunchEnabled) {
    return ''
  }
  return `${createInheritedOrcaIdentityDropBanner()}try {
  process.stderr.write(${JSON.stringify(`${product.name} native launch is unavailable pending isolation checks\n`)})
} finally {
  process.exit(1)
}
`
}
