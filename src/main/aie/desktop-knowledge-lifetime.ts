import { shutdownProfileReceipts } from './receipt-client'

const lifetime = new AbortController()
export const desktopKnowledgeSignal = lifetime.signal
let pending: Promise<unknown> | undefined

export async function runDesktopKnowledge<T>(start: () => Promise<T>) {
  desktopKnowledgeSignal.throwIfAborted()
  if (pending) {
    throw new Error('unavailable')
  }
  const work = Promise.resolve().then(start)
  pending = work
  try {
    const result = await work
    desktopKnowledgeSignal.throwIfAborted()
    return result
  } finally {
    pending = undefined
  }
}

export async function shutdownDesktopKnowledge() {
  lifetime.abort()
  await Promise.all([shutdownProfileReceipts(), pending?.catch(() => {})])
}
