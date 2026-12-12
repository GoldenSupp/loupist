function windowsDesktopLauncher(product) {
  // A disabled batch wrapper must reject input before cmd.exe reparses %*.
  const enabled = product.nativeLaunchEnabled === true && product.globalCliEnabled === true
  return {
    enabled,
    files: [
      {
        from: enabled
          ? 'resources/win32/bin/loupist-aie.cmd'
          : 'resources/win32/bin/loupist-aie-disabled.cmd',
        to: 'bin/loupist-aie.cmd'
      },
      { from: 'native/windows-cli-launcher/.build/loupist-aie.exe', to: 'bin/loupist-aie.exe' }
    ]
  }
}

module.exports = { windowsDesktopLauncher }
