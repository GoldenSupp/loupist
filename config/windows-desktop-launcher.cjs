function windowsDesktopLauncher(product) {
  // A disabled batch wrapper must reject input before cmd.exe reparses %*.
  const enabled = product.nativeLaunchEnabled === true && product.globalCliEnabled === true
  return {
    enabled,
    files: [
      {
        from: enabled
          ? 'resources/win32/bin/loupist.cmd'
          : 'resources/win32/bin/loupist-disabled.cmd',
        to: 'bin/loupist.cmd'
      },
      { from: 'native/windows-cli-launcher/.build/loupist.exe', to: 'bin/loupist.exe' }
    ]
  }
}

module.exports = { windowsDesktopLauncher }
