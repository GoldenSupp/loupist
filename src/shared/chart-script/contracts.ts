import type { InputDef, PlotDef, PlotRow, StudyInstance, StudyValue } from '../chart-compute/model'
import type { Timeframe } from '../rpc-contract/chart-params'

export type ScriptManifest = {
  name: string
  shortTitle?: string
  precision?: number
  overlay: boolean
  inputs: InputDef[]
  plots: PlotDef[]
}

export type ScriptDiagnostic = { code: string; message: string; line: number; col: number }
export type ScriptRecord = {
  slug: string
  versionHash: string
  source: string
  manifest: ScriptManifest
  author: 'user' | 'agent'
}
export type ScriptOrigin = {
  kind: 'script'
  type: 'SCRIPT'
  version: 1
  slug: string
  versionHash: string
  source?: string
  manifest: ScriptManifest
}
export type ScriptSummary = {
  barCount: number
  plots: Record<string, { min?: number; max?: number; last?: number; naCount: number }>
}
export type ScriptVersion = Pick<ScriptRecord, 'slug' | 'versionHash' | 'author'> & {
  name: string
  archivedAt: number
  currentHash?: string
}
export type ScriptResult = {
  history?: ScriptVersion[]
  ok: boolean
  diagnostic?: ScriptDiagnostic
  preview?: string
  mismatch?: { key: string; timestamp?: number; expected: number | null; actual: number | null }
  script?: ScriptRecord
  scripts?: Omit<ScriptRecord, 'source'>[]
  study?: StudyInstance
  versionHash?: string
  manifest?: ScriptManifest
  layoutRevision?: number
  revision?: number
  tf?: Timeframe
  params?: Record<string, StudyValue>
  opsUsed?: number
  summary?: ScriptSummary
  tail?: { timestamp: number; plots: PlotRow }[]
  signals?: { key: string; title: string; count: number; lastAt?: number; timestamps: number[] }[]
}
