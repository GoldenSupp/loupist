function deriveWindowsShortVersionMetadata(version) {
  if (typeof version !== 'string') {
    return {}
  }
  const match = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(version.trim())
  if (!match) {
    return {}
  }
  const [, major, minor, patch] = match
  return {
    shortVersion: `${major}.${minor}.${patch}.0`,
    shortVersionWindows: `${major}.${minor}.${patch}.0`
  }
}

const WINDOWS_SIGNING_PROVIDERS = new Set(['signpath', 'azure', 'unsigned'])

function resolveWindowsSigningProvider(rawValue) {
  if (rawValue === undefined || rawValue === null) {
    return 'unsigned'
  }
  const normalized = String(rawValue).trim().toLowerCase()
  if (normalized === '') {
    return 'unsigned'
  }
  if (!WINDOWS_SIGNING_PROVIDERS.has(normalized)) {
    throw new Error(
      `Invalid ORCA_WINDOWS_SIGNING_PROVIDER "${rawValue}"; expected signpath, azure, or unsigned`
    )
  }
  return normalized
}

function buildElectronBuilderExtraMetadata({
  versionOverride,
  packageVersion,
  isWindowsBuild = false,
  windowsSigningProvider
}) {
  const effectiveVersion = versionOverride || packageVersion
  return {
    ...(versionOverride ? { version: versionOverride } : {}),
    ...deriveWindowsShortVersionMetadata(effectiveVersion),
    ...(isWindowsBuild
      ? { orcaSigningProvider: resolveWindowsSigningProvider(windowsSigningProvider) }
      : {})
  }
}

function isWindowsElectronBuilderTarget({
  platform = process.platform,
  argv = process.argv.slice(2),
  env = process.env
} = {}) {
  const hasExplicitNonWinTarget = argv.some((arg) =>
    ['--mac', '-m', '--macos', '--linux', '-l'].includes(arg)
  )
  if (hasExplicitNonWinTarget) {
    return false
  }
  const hasExplicitWinTarget = argv.some((arg) => ['--win', '-w', '--windows'].includes(arg))
  return (
    hasExplicitWinTarget ||
    env.ORCA_WIN_HOURLY === '1' ||
    env.ORCA_WIN_ADHOC === '1' ||
    env.ORCA_WINDOWS_ARM64_BUILD === '1' ||
    platform === 'win32'
  )
}

module.exports = {
  buildElectronBuilderExtraMetadata,
  deriveWindowsShortVersionMetadata,
  isWindowsElectronBuilderTarget,
  resolveWindowsSigningProvider
}
