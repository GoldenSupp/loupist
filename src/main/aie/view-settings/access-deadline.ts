// Admission has no loss event. Bound the gap between proofs even for a hidden window.
const maximumGap = 1000
type Watch = { expires: number; verify(): void }
const watches = new Set<Watch>()
let timer: ReturnType<typeof setTimeout> | undefined

function schedule() {
  if (timer || !watches.size) {
    return
  }
  let next = Infinity
  for (const watch of watches) {
    next = Math.min(next, watch.expires)
  }
  timer = setTimeout(
    () => {
      timer = undefined
      const now = performance.now()
      for (const watch of watches) {
        if (watch.expires <= now) {
          watch.verify()
        }
      }
      schedule()
    },
    Math.max(1, Math.ceil(next - performance.now()))
  )
  timer.unref()
}

// An ordinary successful access renews its own deadline and skips redundant idle checks.
export function watchAccess(signal: AbortSignal, verify: () => boolean, revoke: () => void) {
  signal.throwIfAborted()
  function renew() {
    watch.expires = performance.now() + maximumGap
  }
  function remove() {
    watches.delete(watch)
    if (!watches.size) {
      clearTimeout(timer)
      timer = undefined
    }
  }
  const watch: Watch = {
    expires: performance.now() + maximumGap,
    verify() {
      try {
        if (!signal.aborted && verify()) {
          renew()
          return
        }
      } catch {
        // A released profile or lost owner fails closed.
      }
      remove()
      try {
        revoke()
      } catch {
        // A destroyed frame cannot prevent other owners from retiring.
      }
    }
  }
  watches.add(watch)
  signal.addEventListener('abort', remove, { once: true })
  schedule()
  return renew
}
