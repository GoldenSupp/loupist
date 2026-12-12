import type {
  PluginMarketplaceHostListing,
  PluginMarketplaceHostSourceState
} from '../../../../../preload/api/plugins/plugin-host-api'
import {
  OFFICIAL_MARKETPLACE_GIT_SOURCE,
  isOfficialMarketplaceGitSource,
  isReservedPluginIdentity,
  isSameGitRepository
} from '../../../../../shared/plugins/catalog/plugin-marketplace'
import {
  COMMUNITY_MARKETPLACE_GIT_SOURCE,
  parsePastedPlugin
} from '../../../../../shared/plugins/catalog/plugin-install-link'
import type { PluginListEntry } from './plugin-list-entries'

/** Detail pages are keyed by ID alone, so never pick a winner among competing listings. */
export function pastedPluginKey(
  value: string,
  entries: readonly Pick<PluginListEntry, 'pluginKey' | 'catalogIds' | 'installed'>[],
  sources: readonly Pick<PluginMarketplaceHostSourceState, 'id' | 'source'>[]
): string | null {
  const selection = parsePastedPlugin(value)
  if (!selection) {
    return null
  }
  const matches = entries.filter((entry) => entry.pluginKey === selection.pluginKey)
  const entry = matches[0]
  if (matches.length !== 1 || !entry || entry.catalogIds.length > 1) {
    return null
  }
  if (entry.installed?.bundled && entry.catalogIds.length === 0) {
    return selection.catalog === 'community' ? null : entry.pluginKey
  }
  const catalogs = sources.filter(({ id }) => id === entry.catalogIds[0])
  const source = catalogs[0]?.source
  if (catalogs.length !== 1 || !source) {
    return null
  }
  const installed = entry.installed?.source?.marketplace
  if (
    entry.installed &&
    !entry.installed.bundled &&
    (entry.installed.isDev ||
      entry.installed.source?.kind !== 'marketplace' ||
      !installed ||
      installed.reference !== source.url ||
      installed.ref !== source.ref)
  ) {
    return null
  }
  const official = source.url === OFFICIAL_MARKETPLACE_GIT_SOURCE.url
  const expected = official ? OFFICIAL_MARKETPLACE_GIT_SOURCE : COMMUNITY_MARKETPLACE_GIT_SOURCE
  if (source.url !== expected.url || source.ref !== expected.ref) {
    return null
  }
  if (!official && (entry.installed?.bundled || isReservedPluginIdentity(entry.pluginKey))) {
    return null
  }
  return !selection.catalog || selection.catalog === (official ? 'official' : 'community')
    ? entry.pluginKey
    : null
}

/** The listing comes from Orca's official or community catalog, whose plugins have public stats. */
export function isPublicCatalogListing(
  listing: PluginMarketplaceHostListing | null,
  catalogById: ReadonlyMap<string, PluginMarketplaceHostSourceState>
): boolean {
  if (!listing) {
    return false
  }
  const url = catalogById.get(listing.marketplaceSourceId)?.source.url
  return Boolean(
    url &&
    (isOfficialMarketplaceGitSource(url) ||
      isSameGitRepository(url, COMMUNITY_MARKETPLACE_GIT_SOURCE.url))
  )
}
