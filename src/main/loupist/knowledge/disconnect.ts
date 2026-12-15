import type { StorageClient } from '../storage/client'
import type { Mount } from './markdown'

export async function disconnectSource(
  storage: StorageClient,
  scope: string,
  id: string,
  current: () => boolean,
  signal: AbortSignal
) {
  const update = async (
    family: 'sources' | 'source_revocations',
    modify: (body: Buffer | null) => unknown
  ) => {
    const row = { family, scope }
    for (let attempt = 0; ; attempt++) {
      const { version, body } = await storage.read(row, current)
      try {
        await storage.write(row, version, Buffer.from(JSON.stringify(modify(body))), current, {
          signal
        })
        return
      } catch (error) {
        if (attempt >= 7 || !(error instanceof Error) || error.message !== 'conflict') {
          throw error
        }
      }
    }
  }
  // A separate durable denial survives interruption or a competing settings write.
  await update('source_revocations', (body) => {
    const ids: string[] = body ? JSON.parse(body.toString()) : []
    return [...new Set([...ids, id])]
  })
  await update('sources', (body) => {
    const data: Mount[] | { mounts: Mount[] } = body ? JSON.parse(body.toString()) : []
    const keep = (m: Mount) => m.id !== id
    return Array.isArray(data) ? data.filter(keep) : { ...data, mounts: data.mounts.filter(keep) }
  })
}
