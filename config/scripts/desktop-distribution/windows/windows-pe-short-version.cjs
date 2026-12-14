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

function buildElectronBuilderExtraMetadata({ versionOverride, packageVersion }) {
  const effectiveVersion = versionOverride || packageVersion
  return {
    ...(versionOverride ? { version: versionOverride } : {}),
    ...deriveWindowsShortVersionMetadata(effectiveVersion)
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
  isWindowsElectronBuilderTarget
}
