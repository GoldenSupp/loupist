import { useEffect, useRef, useState } from 'react'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { readRuntimeHostResources, type RuntimeHostResourceResult } from './runtime-host-resources'

const RUNTIME_RESOURCE_TIMEOUT_MS = 5_000

function callDiagnosticsMemory(environmentId: string, manual: boolean): Promise<unknown> {
  return callRuntimeRpc<unknown>(
    { kind: 'environment', environmentId },
    'diagnostics.memory',
    { includeAgents: true },
    {
      timeoutMs: RUNTIME_RESOURCE_TIMEOUT_MS,
      // Why: a Refresh after the server comes back must ask it, not replay a cached failure.
      reuseRecentCompatibilityFailure: !manual
    }
  )
}

function createResourcePollTimer(poll: () => void, pollMs: number) {
  let timer: number | undefined
  return {
    start() {
      if (timer === undefined) {
        timer = window.setInterval(poll, pollMs)
      }
    },
    stop() {
      window.clearInterval(timer)
      timer = undefined
    }
  }
}

type State = { key: string | null; result: RuntimeHostResourceResult | null }

export function useRuntimeHostResources(
  open: boolean,
  environmentId: string | null,
  pollMs: number
): { result: RuntimeHostResourceResult | null; refresh: () => void } {
  const sessionKey = open ? environmentId : null
  // Why keyed and reset on cleanup: a reopened panel or another server never shows old samples.
  const [state, setState] = useState<State>({ key: null, result: null })
  const pollRef = useRef<(manual: boolean) => void>(() => {})

  useEffect(() => {
    if (sessionKey === null) {
      return
    }
    let cancelled = false
    let inFlight = false
    let manualQueued = false
    let misses = 0
    const poll = (manual = false): void => {
      // Why: a slow server must not stack requests; a Refresh asked meanwhile runs once it answers.
      if (inFlight) {
        if (manual) {
          manualQueued = true
        }
        return
      }
      inFlight = true
      void readRuntimeHostResources(
        sessionKey,
        (environmentId) => callDiagnosticsMemory(environmentId, manual),
        () => !cancelled
      ).then((result) => {
        inFlight = false
        if (result === null || cancelled) {
          return
        }
        misses = result.status === 'unreachable' ? misses + 1 : 0
        // A server that needs an update stops being polled; Refresh still asks.
        if (result.status === 'update-required') {
          timer.stop()
        } else {
          timer.start()
        }
        setState((prev) =>
          // One slow answer keeps a shown sample; with nothing shown yet, the failure shows now.
          misses === 1 && prev.key === sessionKey && prev.result?.status === 'sampled'
            ? prev
            : prev.key === sessionKey &&
                prev.result?.status === result.status &&
                result.status !== 'sampled'
              ? prev
              : { key: sessionKey, result }
        )
        if (manualQueued) {
          manualQueued = false
          poll(true)
        }
      })
    }
    const timer = createResourcePollTimer(() => poll(), pollMs)
    pollRef.current = poll
    poll()
    timer.start()
    return () => {
      cancelled = true
      pollRef.current = () => {}
      timer.stop()
      setState({ key: null, result: null })
    }
  }, [sessionKey, pollMs])

  return {
    result: state.key === sessionKey && sessionKey !== null ? state.result : null,
    refresh: () => pollRef.current(true)
  }
}
