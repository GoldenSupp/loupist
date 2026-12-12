import { app } from 'electron'
import { pluginHostVersion } from '../../../shared/plugins/installation/plugin-host-version'
import {
  normalizePluginConsents,
  normalizePluginIdList
} from '../../../shared/plugins/approval/plugin-consent-state'
import { ORCA_CLOUD_TEAM_POLICY_FLAGS } from '../../../shared/orca-profiles/orca-cloud-team-policy'
import type { DesktopCore } from '../../core-desktop/desktop-core'
import type { Store } from '../../persistence/loading-store/store'
import { getActiveTeamCapabilities } from '../../orca-profiles/cloud-auth/active-team-capabilities'
import { PluginService } from '../../plugins/plugin-service'
import { PluginKillListService } from '../../plugins/catalog/plugin-kill-list-service'
import { getPluginsDataDir } from '../../plugins/discovery/plugin-discovery'
import {
  bundledPluginRootForApp,
  readBundledDataPlugins
} from '../../plugins/bootstrap/plugin-bundled-bootstrap'
import { findTeamPluginBlock } from '../../plugins/installation/plugin-team-install-policy'
import { bindDesktopPluginNotices } from './desktop-plugin-notices'

export async function initializeMacLocalPlugins(core: DesktopCore, store: Store): Promise<void> {
  const userDataPath = app.getPath('userData')
  const hostVersion = pluginHostVersion(app.getVersion())
  const root = bundledPluginRootForApp(app)
  const safety = new PluginKillListService({ pluginsDataDir: getPluginsDataDir(userDataPath) })
  await safety.initialize()
  core.pluginKillListService = safety
  const plugins = new PluginService({
    userDataPath,
    hostVersion,
    readBundledDataOnly: () => readBundledDataPlugins(root, hostVersion),
    isPluginSystemEnabled: () =>
      store.getSettings().pluginSystemEnabled === true &&
      getActiveTeamCapabilities()?.flags[ORCA_CLOUD_TEAM_POLICY_FLAGS.plugins] !== false,
    getDisabledPlugins: () => normalizePluginIdList(store.getSettings().disabledPlugins),
    getPluginConsents: () => normalizePluginConsents(store.getSettings().pluginConsents),
    getDevPluginPaths: () => [],
    getPluginKillListEntry: (key) => safety.find(key) ?? findTeamPluginBlock(key)
  })
  try {
    await plugins.initialize()
  } catch (error) {
    await plugins.dispose()
    console.warn('[plugins] bundled data unavailable', error)
    return
  }
  core.pluginService = plugins
  bindDesktopPluginNotices(plugins, store)
  store.onSettingsChanged((updates) => {
    if ('pluginSystemEnabled' in updates) {
      void plugins.refresh().catch((error) => console.warn('[plugins] data refresh failed', error))
    }
  })
}
