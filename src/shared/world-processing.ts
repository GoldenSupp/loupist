export type WorldProcessingRoute = {
  agent?: 'pi' | 'claude'
  option?: string
  provider: string
  model: string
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
