export type WorldProcessingIsolation = 'tool-free' | 'read-only-sandbox'

export type WorldProcessingRoute = {
  agent?: string
  option?: string
  provider: string
  model: string
  label?: string
  isolation?: WorldProcessingIsolation
}
export type WorldProcessingPreference = WorldProcessingRoute | null

export type WorldProcessingRequest = {
  requestId: string
  revision: string
  source: string
  start: number
  end: number
}

export type WorldProcessingState = {
  preference: WorldProcessingPreference
  choices: WorldProcessingRoute[]
  revision: string
  status:
    | 'disabled'
    | 'unavailable'
    | 'ready'
    | 'running'
    | 'cancelled'
    | 'failed'
    | 'unknown'
    | 'completed'
    | 'no_evidence'
  reason?: 'account' | 'model' | 'host'
  requestId?: string
  runId?: string
}

export type WorldProcessingResult<T> = { state: WorldProcessingState; draft?: T }
