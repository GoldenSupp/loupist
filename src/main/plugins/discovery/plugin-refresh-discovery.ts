import type { PluginConsentLists } from '../../../shared/plugins/approval/plugin-consent-state'
import type { PluginServiceOptions } from '../plugin-service-options'
import { discoverPlugins, getUserPluginsDir, type DiscoveredPlugin } from './plugin-discovery'

export async function discoverForRefresh(
  options: PluginServiceOptions,
  devPaths: readonly string[],
  consentLists: PluginConsentLists
): Promise<{ next: DiscoveredPlugin[]; bundleFailure?: unknown }> {
  if (options.readBundledDataOnly) {
    try {
      return { next: await options.readBundledDataOnly() }
    } catch (bundleFailure) {
      // Revoke the previous snapshot before reporting a failed integrity check.
      return { next: [], bundleFailure }
    }
  }
  const next = await discoverPlugins({
    pluginsDir: getUserPluginsDir(options.userDataPath),
    devPluginPaths: devPaths,
    hostVersion: options.hostVersion,
    requiredPluginKeys: consentLists.requiredPlugins
  })
  return { next }
}
