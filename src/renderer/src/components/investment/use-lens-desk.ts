import { useCallback, useEffect, useRef, useState } from 'react'
import type { LensDesk, LensRequest } from '../../../../shared/loupist/lens'

export function useLensDesk(workspace: string) {
  const api = window.api?.loupist
  const [desk, setDesk] = useState<LensDesk>()
  const [readFailed, setReadFailed] = useState(false)
  const [save, setSave] = useState<'idle' | 'saving' | 'failed'>('idle')
  const generation = useRef(0)
  // A notification can refresh the desk before the user's change has settled.
  const pendingSave = useRef<number | null>(null)

  const run = useCallback(
    async (request: LensRequest) => {
      const write = request.action !== 'read'
      if (!api?.lensDesk || (write && pendingSave.current !== null)) {
        return
      }
      const ticket = ++generation.current
      if (write) {
        pendingSave.current = ticket
        setSave('saving')
      }
      let failed = false
      try {
        const result = await api.lensDesk({ ...request, selector: `id:${workspace}` })
        if (ticket === generation.current) {
          setDesk(result)
          setReadFailed(false)
        }
      } catch {
        failed = true
        if (!write && ticket === generation.current) {
          setDesk(undefined)
          setReadFailed(true)
        }
      }
      if (ticket === pendingSave.current) {
        pendingSave.current = null
        setSave(failed ? 'failed' : 'idle')
      }
    },
    [api, workspace]
  )

  useEffect(() => {
    if (!api?.lensDesk) {
      return
    }
    const invalidate = () => {
      generation.current++
      pendingSave.current = null
    }
    const off = api.subscribe((notice) => {
      if (
        notice.workspace === workspace &&
        notice.domain === 'knowledge' &&
        !notice.chatKnowledge
      ) {
        if (notice.revoked) {
          invalidate()
          setDesk(undefined)
          setSave('idle')
        }
        void run({ action: 'read' })
      }
    })
    void run({ action: 'read' })
    return () => {
      invalidate()
      off()
    }
  }, [api, run, workspace])

  return {
    desk,
    busy: save === 'saving',
    readFailed: readFailed || desk?.refreshFailed,
    saveFailed: save === 'failed',
    submit: (request: LensRequest) => void run(request)
  }
}
