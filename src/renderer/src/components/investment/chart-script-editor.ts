import { useCallback, useState } from 'react'
import type { ScriptDiagnostic } from '../../../../shared/chart-script/contracts'

export type ChartScriptTarget = {
  slug?: string
  source?: string
  versionHash?: string
  id?: string
  diagnostic?: ScriptDiagnostic
}

type Drawer = {
  scope: string
  serial: number
  target: ChartScriptTarget
  open: boolean
  busy: boolean
  dirty: boolean
  pending?: ChartScriptTarget
}

function start(scope: string, serial: number, target: ChartScriptTarget): Drawer {
  return { scope, serial, target, open: true, busy: false, dirty: false }
}

export function useChartScriptEditor(scope: string) {
  const [panel, setPanel] = useState<Drawer>()
  const openScript = useCallback(
    (target: ChartScriptTarget = {}) => {
      setPanel((current) => {
        if (current && current.scope === scope && (current.dirty || current.busy)) {
          const sameStudy =
            current.target.id &&
            target.id === current.target.id &&
            target.versionHash === current.target.versionHash
          return { ...current, open: true, pending: sameStudy ? undefined : target }
        }
        return start(scope, (current?.serial ?? 0) + 1, target)
      })
    },
    [scope]
  )

  function update(patch: Partial<Omit<Drawer, 'scope' | 'serial'>>) {
    setPanel((current) =>
      current?.scope === scope && current.serial === panel?.serial
        ? { ...current, ...patch }
        : current
    )
  }
  function discard() {
    setPanel((current) =>
      current?.scope === scope &&
      current.serial === panel?.serial &&
      current.pending &&
      !current.busy
        ? start(scope, current.serial + 1, current.pending)
        : current
    )
  }

  return { openScript, drawer: panel?.scope === scope && { panel, update, discard } }
}

export type ScriptDrawer = Exclude<ReturnType<typeof useChartScriptEditor>['drawer'], false>
