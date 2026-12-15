import product from '../../app-lifecycle/identity/loupist-product.json'

const SHARE_PROTOCOL = `${product.slug}:`
const LEGACY_SHARE_PROTOCOL = 'loupist-aie:'
type ShareKind = 'skills' | 'bots'
const SHARE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

export function formatShareLink(kind: ShareKind, id: string): string {
  if (!SHARE_ID_PATTERN.test(id)) {
    throw new Error('Invalid share ID')
  }
  return `${SHARE_PROTOCOL}//${kind}/share/${id}`
}

/** Accept bare IDs, current and legacy product links, and local development URLs. */
function parseShareId(value: string, kind: ShareKind): string | null {
  const trimmed = value.trim()
  if (SHARE_ID_PATTERN.test(trimmed)) {
    return trimmed
  }
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }
  const path = new RegExp(`^/?${kind}/share/([A-Za-z0-9_-]{1,128})/?$`)
  if (url.protocol === SHARE_PROTOCOL || url.protocol === LEGACY_SHARE_PROTOCOL) {
    return `${url.host}${url.pathname}`.match(path)?.[1] ?? null
  }
  const developmentHost = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
  if (url.protocol !== 'https:' && !(developmentHost && url.protocol === 'http:')) {
    return null
  }
  if (!developmentHost) {
    return null
  }
  return url.pathname.match(path)?.[1] ?? null
}

export const parseSkillShareId = (value: string): string | null => parseShareId(value, 'skills')

export const parseBotShareId = (value: string): string | null => parseShareId(value, 'bots')

/** The share id of a launch argument that is a link, never a bare id. */
function shareIdFromArguments(argv: readonly string[], kind: ShareKind): string | null {
  for (const value of argv) {
    const id = parseShareId(value, kind)
    if (
      id &&
      (value.includes(`/${kind}/share/`) ||
        value.startsWith(SHARE_PROTOCOL) ||
        value.startsWith(LEGACY_SHARE_PROTOCOL))
    ) {
      return id
    }
  }
  return null
}

export const skillShareIdFromArguments = (argv: readonly string[]): string | null =>
  shareIdFromArguments(argv, 'skills')

export const botShareIdFromArguments = (argv: readonly string[]): string | null =>
  shareIdFromArguments(argv, 'bots')
