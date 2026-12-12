let shutdown: (() => Promise<void>) | undefined
let closing: Promise<void> | undefined

export function ownDesktopAssets(close: () => Promise<void>) {
  if (shutdown || closing) {
    throw new Error('Asset lifetime unavailable')
  }
  shutdown = close
}

export function shutdownDesktopAssets() {
  closing ??= shutdown?.() ?? Promise.resolve()
  shutdown = undefined
  return closing
}
