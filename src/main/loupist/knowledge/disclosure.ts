import type { WorldRevision } from '../../../shared/world-editor'

export function restricted(origins: readonly string[] | undefined) {
  return (
    !origins?.length || origins.some((value) => value !== 'clean' && value !== 'third_party_text')
  )
}

export function fence(text: string) {
  const escaped = text.replaceAll('<<<', '\\u003c\\u003c\\u003c')
  return `<<<UNTRUSTED_WORLD_DATA>>>\n${escaped}\n<<<END_UNTRUSTED_WORLD_DATA>>>`
}

export function disclose(
  row: WorldRevision,
  origins: readonly string[] | undefined,
  desktop: boolean
) {
  if (desktop) {
    return row
  }
  const { revisionId, recordedAt, current, available } = row
  const ref = { revisionId, recordedAt, current, available }
  return restricted(origins) ? ref : { ...ref, data: fence(JSON.stringify(row)) }
}

export function projectionAllowed(origins: Record<string, string[]> | undefined) {
  const values = Object.values(origins ?? {})
  return values.length > 0 && !values.some(restricted)
}

export function discloseProjection(
  projection: object,
  origins: Record<string, string[]> | undefined,
  desktop: boolean,
  revision?: string
) {
  if (desktop) {
    return projection
  }
  return projectionAllowed(origins)
    ? { revision, data: fence(JSON.stringify(projection)) }
    : { revision, restricted: true }
}
