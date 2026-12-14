import { shutdownProfileReceipts } from '../aie/receipt-client'

const lifetime = new AbortController()
export const desktopKnowledgeSignal = lifetime.signal
const pending = new Set<Promise<unknown>>()

export async function runDesktopKnowledge<T>(start: () => Promise<T>) {
  desktopKnowledgeSignal.throwIfAborted()
  if (pending.size >= 32) {
    throw new Error('unavailable')
  }
  const work = Promise.resolve().then(start)
  pending.add(work)
  try {
    const result = await work
    desktopKnowledgeSignal.throwIfAborted()
    return result
  } finally {
    pending.delete(work)
  }
}

let assets: (() => Promise<void>) | undefined
let closing: Promise<void> | undefined

export function ownDesktopAssets(close: () => Promise<void>) {
  if (assets || closing) {
    throw new Error('Asset lifetime unavailable')
  }
  assets = close
}
async function retire() {
  lifetime.abort()
  await Promise.all([assets?.(), shutdownProfileReceipts(), Promise.allSettled(pending)])
  assets = undefined
}
export function shutdownLoupist() {
  return (closing ??= retire())
}
