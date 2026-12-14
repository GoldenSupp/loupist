import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../../worker-threads/worker-thread-entry-path'
import { spawnWorkerThread } from '../../worker-threads/worker-thread-spawn'
import { createAssetProfile } from '../../aie/asset-session'
import { requireThat } from '../../aie/contract'

export type Profile = ReturnType<typeof createAssetProfile>
const catalogs = new Map<string, Profile>()
export function installCatalog(
  directory: string,
  change: NonNullable<Parameters<typeof createAssetProfile>[2]>
) {
  requireThat(!catalogs.has(directory), 'unavailable')
  const assets = createAssetProfile(
    directory,
    () =>
      spawnWorkerThread(
        resolveWorkerThreadEntryPath(
          currentWorkerEntryLayout(__dirname),
          'asset-cache-worker-entry.js'
        ),
        { name: 'orca-asset-cache', workerData: { directory } }
      ),
    change
  )
  catalogs.set(directory, assets)
  return assets
}
export function catalogFor(directory: string) {
  const assets = catalogs.get(directory)
  requireThat(assets, 'unavailable')
  return assets
}
export async function retireCatalog(directory: string) {
  const assets = catalogFor(directory)
  catalogs.delete(directory)
  await assets.close()
}
