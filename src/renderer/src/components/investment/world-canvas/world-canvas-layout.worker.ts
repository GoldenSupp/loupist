import { computeWorldLayout } from './world-canvas-layout-engine'
import type { WorldLayoutRequest, WorldLayoutResponse } from './world-canvas-layout-protocol'

self.onmessage = (event: MessageEvent<WorldLayoutRequest>): void => {
  const request = event.data
  const startedAt = performance.now()
  try {
    const positions = computeWorldLayout(request)
    const response: WorldLayoutResponse = {
      token: request.token,
      ok: true,
      positions,
      algorithm: request.algorithm,
      elapsedMs: performance.now() - startedAt
    }
    self.postMessage(response)
  } catch (error) {
    const response: WorldLayoutResponse = {
      token: request.token,
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    }
    self.postMessage(response)
  }
}
