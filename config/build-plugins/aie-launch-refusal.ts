import product from '../../src/shared/app-lifecycle/identity/aie-product.json'
import { createInheritedOrcaIdentityDropBanner } from './inherited-orca-identity-banner'

// No require or throw here: the fatal logger and compile cache both run before source guards.
export function createAieDisabledEntry(emptyArgvUsage?: string): string {
  if (product.nativeLaunchEnabled) {
    return ''
  }
  // Preserve command-line help even though the restricted entry exits before the parser loads.
  const usage = emptyArgvUsage
    ? `  if (process.argv.length === 2) process.stderr.write(${JSON.stringify(`${emptyArgvUsage}\n`)})\n`
    : ''
  return `${createInheritedOrcaIdentityDropBanner()}try {
${usage}  process.stderr.write(${JSON.stringify(`${product.name} native launch is unavailable pending isolation checks\n`)})
} finally {
  process.exit(1)
}
`
}
