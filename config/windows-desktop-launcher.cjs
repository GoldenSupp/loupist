function windowsDesktopLauncher(product) {
  const enabled = product.nativeLaunchEnabled === true && product.globalCliEnabled === true
  return {
    enabled,
    files: [
      ...(enabled ? [{ from: 'resources/win32/bin/loupist.cmd', to: 'bin/loupist.cmd' }] : []),
      { from: 'native/windows-cli-launcher/.build/loupist.exe', to: 'bin/loupist.exe' }
    ]
  }
}

module.exports = { windowsDesktopLauncher }
