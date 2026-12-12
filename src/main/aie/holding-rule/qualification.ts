import { macLocalBuild } from '../../startup/mac-local-build'

// Source-only gate until local process, structured admission and notification delivery qualify.
const qualified = false

export function holdingRulesEnabled() {
  return qualified && macLocalBuild && process.platform === 'darwin'
}
