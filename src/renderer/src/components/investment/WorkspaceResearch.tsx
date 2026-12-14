import { useEffect, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import type { WorldRevision } from '../../../../shared/world-editor'
import type {
  WorldProcessingPreference,
  WorldProcessingState
} from '../../../../shared/world-processing'
import { Button } from '../ui/button'
import { Textarea } from '../ui/textarea'
import { AccessControls, useWorkspaceData } from './WorkspaceData'
import { ModelChoice, routeKey } from './world-processor/Settings'
import { useProcessingLabels } from './world-processor/labels'

export function WorkspaceResearch({
  workspace,
  view
}: {
  workspace: string
  view: 'world' | 'lens'
}) {
  const t = useTranslate()
  const labels = useProcessingLabels()
  const data = useWorkspaceData(workspace, 'knowledge')
  const { hub, api, selector, busy, run } = data
  const [rows, setRows] = useState<WorldRevision[]>()
  const [state, setState] = useState<WorldProcessingState>()
  const [choice, setChoice] = useState<WorldProcessingPreference>(null)
  const [passage, setPassage] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!hub?.native || !api) {
      setRows(undefined)
      setState(undefined)
      return
    }
    let current = true
    const request = { selector, action: view }
    void Promise.all([
      api.knowledge({ ...request, verb: 'list', requestId: createNonSecureContextUuid() }),
      view === 'world'
        ? api.knowledge({
            selector,
            action: 'world',
            verb: 'models',
            requestId: createNonSecureContextUuid()
          })
        : undefined
    ])
      .then(([records, processor]) => {
        if (!current) {
          return
        }
        const snapshot = processor
        setRows(records)
        setState(snapshot)
        setChoice(snapshot?.preference ?? null)
        setFailed(false)
      })
      .catch(() => {
        if (current) {
          setFailed(true)
          setRows(undefined)
          setState(undefined)
        }
      })
    return () => {
      current = false
    }
  }, [hub, api, selector, view])
  if (!hub?.native) {
    return null
  }
  return (
    <div className="space-y-3 text-xs">
      <AccessControls data={data} />
      {failed && (
        <p role="alert">
          {t(
            'investment.world.access',
            'Records unavailable. Check the workspace knowledge settings.'
          )}
        </p>
      )}
      {rows && (
        <div className="divide-y divide-border">
          {!rows.length && (
            <p className="text-muted-foreground">
              {t('investment.world.emptyWorkspace', 'No reviewed records yet.')}
            </p>
          )}
          {rows.map((row) => (
            <details className="py-2" key={row.revisionId}>
              <summary className="cursor-pointer font-medium">
                {row.from} · {row.relation} · {row.to}
              </summary>
              <p className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">
                {row.source.slice(row.start, row.end)}
              </p>
            </details>
          ))}
        </div>
      )}
      {state && (
        <div className="space-y-2 rounded-md border p-3">
          <h3 className="font-medium">{labels.title}</h3>
          <p className="text-muted-foreground">{labels.separate}</p>
          <ModelChoice
            labels={labels}
            state={state}
            value={choice}
            change={setChoice}
            disabled={busy}
          />
          {routeKey(choice) !== routeKey(state.preference) && (
            <Button
              size="xs"
              disabled={busy}
              onClick={() =>
                void run(async () =>
                  api?.knowledge({
                    selector,
                    action: 'world',
                    verb: 'configure',
                    agent: choice?.agent ?? 'off',
                    model: choice?.option ?? 'off',
                    requestId: createNonSecureContextUuid()
                  })
                )
              }
            >
              {t('investment.world.proposeModel', 'Review model change')}
            </Button>
          )}
          {state.preference && (
            <>
              <Textarea
                value={passage}
                maxLength={1024}
                disabled={busy}
                placeholder={t('investment.world.passage', 'Paste a passage for extraction')}
                onChange={(e) => setPassage(e.target.value)}
              />
              <Button
                size="xs"
                variant="outline"
                disabled={
                  !passage.trim() ||
                  busy ||
                  state.status === 'unavailable' ||
                  state.status === 'running'
                }
                onClick={() =>
                  void run(async () => {
                    await api?.knowledge({
                      selector,
                      action: 'world',
                      verb: 'extract',
                      input: passage,
                      requestId: createNonSecureContextUuid()
                    })
                    setPassage('')
                  })
                }
              >
                {t('investment.world.proposeExtraction', 'Review extraction')}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
