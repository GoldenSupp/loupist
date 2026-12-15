import { readFile, unlink } from 'node:fs/promises'
import { inLoupistCredentialOrder } from '../../credentials/loupist-credential-root'
import { getLegacyViewerPath } from './linear-credential-paths'
import type { LinearViewer } from '../../../shared/linear/workspace-types'

let cachedLegacyViewer: LinearViewer | null = null
let legacyViewerLoadedFromDisk = false

async function readLegacyViewerFromDisk(): Promise<LinearViewer | null> {
  const path = getLegacyViewerPath()
  try {
    const raw = await readFile(path, { encoding: 'utf-8' })
    const parsed = JSON.parse(raw) as Partial<LinearViewer>
    if (typeof parsed?.displayName !== 'string' || typeof parsed?.organizationName !== 'string') {
      return null
    }
    return {
      displayName: parsed.displayName,
      email: typeof parsed.email === 'string' ? parsed.email : null,
      organizationId: typeof parsed.organizationId === 'string' ? parsed.organizationId : undefined,
      organizationName: parsed.organizationName,
      organizationUrlKey:
        typeof parsed.organizationUrlKey === 'string' ? parsed.organizationUrlKey : undefined
    }
  } catch {
    return null
  }
}

export function getLegacyViewer(): Promise<LinearViewer | null> {
  return inLoupistCredentialOrder(getLegacyViewerPath(), async () => {
    if (!legacyViewerLoadedFromDisk) {
      cachedLegacyViewer = await readLegacyViewerFromDisk()
      legacyViewerLoadedFromDisk = true
    }
    return cachedLegacyViewer
  })
}

export function clearLegacyViewerOnDisk(): Promise<void> {
  return inLoupistCredentialOrder(getLegacyViewerPath(), async () => {
    await unlink(getLegacyViewerPath()).catch(() => {})
    resetLegacyViewerCache()
  })
}

// Keep the empty cache loaded so removal does not trigger another disk read.
export function forgetLegacyViewer(): void {
  cachedLegacyViewer = null
  legacyViewerLoadedFromDisk = true
}

function resetLegacyViewerCache(): void {
  cachedLegacyViewer = null
  legacyViewerLoadedFromDisk = false
}
