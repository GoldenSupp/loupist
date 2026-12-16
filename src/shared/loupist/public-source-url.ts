import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

const privateHost =
  /(?:^|\.)(?:localhost|localdomain|local|internal|intranet|lan|home|corp|arpa|onion|nip\.io|sslip\.io|localtest\.me)$/
const credential =
  /(?:token|password|passwd|secret|signature|credential|authorization|session|cookie|apikey|accesskey|privatekey|authkey|keypairid|bearer|hmac|^xamz|^xgoog|^(?:auth|sig|sign|signed|key|jwt|policy|oauth|sas|expires)$)/

// Check the literal destination without a network lookup. URL canonicalizes unusual IP spellings.
function allowedSource(value: string, world: boolean): boolean {
  if (
    typeof value !== 'string' ||
    value.length > 2048 ||
    !value.isWellFormed() ||
    !/^https?:\/\/[^/\\?#@\s]+(?:[/?#]|$)/i.test(value) ||
    /[\s\\\p{Cc}\p{Cf}]/u.test(value)
  ) {
    return false
  }
  try {
    const url = new URL(value)
    const host = url.hostname.replace(/\.$/, '')
    if (
      url.username ||
      url.password ||
      !host.includes('.') ||
      privateHost.test(host) ||
      /^\d+(?:\.\d+){3}$/.test(host) ||
      host.split('.').some((part) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))
    ) {
      return false
    }
    const decoded = decodeURIComponent(value).normalize('NFKC')
    if (
      (world && /[a-f0-9]{64}/i.test(decoded)) ||
      /[\\\p{Cc}\p{Cf}]|%[\da-f]{2}|(?:file|loupist):|(?:[/?#=&])(?:[a-z]:\/|~\/)|[?#=&]\s*\/(?:Users|home|private|tmp|var|etc|Volumes)\/|\/(?:token|auth|sig|signature|api[_-]?key)\//iu.test(
        decoded
      )
    ) {
      return false
    }
    for (const entry of decoded.split(/[?#&;/]/)) {
      if (!/[=:]/.test(entry)) {
        continue
      }
      const name = entry
        .split(/[=:]/, 1)[0]
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
      if (credential.test(name)) {
        return false
      }
    }
    return true
  } catch {
    return false
  }
}

export const isPublicSourceUrl = (value: string) => allowedSource(value, false)

const sourceSchema = (world: boolean) =>
  lazyZodSchema(() =>
    z
      .string()
      .refine(
        (value) => allowedSource(value, world),
        'Use a public HTTP or HTTPS source URL without credentials or signatures.'
      )
  )
export const publicSourceUrl = sourceSchema(false)
// World bundles also reserve 64-digit hex identifiers for local records.
export const worldSourceUrl = sourceSchema(true)
