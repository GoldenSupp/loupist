import type { PreviewRun } from './event-receipts'

export type PreviewRequest = PreviewRun & { positions: number; revision: number }
type Preview = PreviewRun & { state: 'settled'; result: number | string }

type Adapter = {
  device: 'local'
  available(): boolean
  preview(request: PreviewRequest): Promise<Preview>
}

// Disconnected targets receive counts and receipt references only. No process or model launcher.
export const previewTargets: Record<PreviewRun['target'], Adapter> = {
  program: {
    device: 'local',
    available: () => true,
    async preview({ positions, revision: _revision, ...run }) {
      return { ...run, state: 'settled', result: positions }
    }
  },
  agent: {
    device: 'local',
    available: () => true,
    async preview({ positions, revision, ...run }) {
      return { ...run, state: 'settled', result: `#${revision} · ${positions}` }
    }
  }
}
