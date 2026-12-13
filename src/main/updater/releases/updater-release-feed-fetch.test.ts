import { expect, it, vi } from 'vitest'
import { fetchReleaseFeedTags } from './updater-release-feed-fetch'
import { getPlatformManifestStatus, requestReleaseHead } from './updater-release-readiness'

vi.mock('electron', () => ({
  get net(): never {
    throw new Error('Disabled release probes must not open the network')
  }
}))

it('keeps direct release checks offline even outside the updater lifecycle', async () => {
  await expect(fetchReleaseFeedTags()).resolves.toBeNull()
  await expect(
    requestReleaseHead('https://github.com/stablyai/orca/releases/latest')
  ).resolves.toBeNull()
  await expect(getPlatformManifestStatus('v1.4.300')).resolves.toEqual({
    readiness: 'unavailable',
    daemonProtocolVersion: null
  })
})
