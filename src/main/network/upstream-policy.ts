import { macLocalBuild } from '../startup/mac-local-build'

export function offlineMacRequest(url: string): boolean {
  return (
    macLocalBuild &&
    process.env.ORCA_BACKGROUND_LAUNCH === '1' &&
    /^(?:https?|wss?|ftp):/i.test(url)
  )
}

// Match by origin and repository owner so unrelated GitHub projects remain reachable.
export function blockedUpstream(raw: string): boolean {
  const url = URL.parse(raw)
  if (!url) {
    return false
  }
  const host = url.hostname.replace(/\.+$/, '')
  if (
    /(^|\.)(?:onorca\.dev|orca\.dev|stablyai\.com|stably\.ai|posthog\.com|sentry\.io)$/.test(host)
  ) {
    return true
  }
  return (
    /(^|\.)(?:github\.com|githubusercontent\.com)$/.test(host) &&
    /^\/(?:repos\/|user\/starred\/)?stablyai(?:\/|$)/i.test(url.pathname)
  )
}
