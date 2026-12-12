import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import type { WorldFact } from '../../../../../shared/world-editor'
import type {
  WorldProcessingState,
  WorldProcessingPreference
} from '../../../../../shared/world-processing'
import type { WorldProcessingIPCRequest } from '../../../../../shared/world-processing-ipc'
import { Button } from '../../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../ui/collapsible'
import type { EditorSession } from '../world-editor/session'
import { Conversation, ModelChoice, routeKey, routeName } from './Settings'
import { useProcessingLabels, type ProcessingLabels } from './labels'
import { suggestion, type Suggestion } from './proposal'

type Props = {
  session: EditorSession
  fact?: WorldFact
  eligible?: boolean
  previous?: string
  propose?: (value: Suggestion) => void
}
type Pending = { op: WorldProcessingIPCRequest['op']; requestId?: string }
type Problem = 'stale' | 'unavailable' | 'invalid' | 'cancelled' | 'error'

export function Processor(props: Props) {
  const labels = useProcessingLabels()
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  return (
    <div className="min-w-0 rounded-md border p-2">
      <Collapsible
        open={open}
        onOpenChange={setOpen}
        onKeyDown={(event) => {
          if (
            open &&
            event.key === 'Escape' &&
            !event.defaultPrevented &&
            !isImeOwnedKeyboardEvent(event)
          ) {
            event.preventDefault()
            event.stopPropagation()
            if (!event.repeat) {
              setOpen(false)
              trigger.current?.focus()
            }
          }
        }}
      >
        <CollapsibleTrigger asChild>
          <Button
            ref={trigger}
            type="button"
            variant="ghost-inset"
            size="sm"
            className="h-auto min-h-8 max-w-full text-left whitespace-normal group w-full justify-start"
          >
            <ChevronRight className="group-data-[state=open]:rotate-90" />
            {labels.title}
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent>{open && <Controls {...props} labels={labels} />}</CollapsibleContent>
      </Collapsible>
    </div>
  )
}

function Controls({
  session,
  fact,
  eligible,
  previous,
  propose,
  labels
}: Props & { labels: ProcessingLabels }) {
  const { target, signal, verify } = session
  const send = window.api?.worldProcessing
  const [state, setState] = useState<WorldProcessingState>()
  const [choice, setChoice] = useState<WorldProcessingPreference>(null)
  const [problem, setProblem] = useState<Problem>()
  const [pending, setPending] = useState<Pending>()
  const current = useRef<Pending | null>(null)
  const mounted = useRef(false)
  const inputKey = JSON.stringify([fact, previous])
  const ready =
    !!state?.preference &&
    state.choices.some((item) => routeKey(item) === routeKey(state.preference))
  const changed = state && routeKey(choice) !== routeKey(state.preference)
  const running = state?.status === 'running'
  const requestId = pending?.requestId ?? (running ? state.requestId : undefined)
  const retry = state && ['failed', 'cancelled', 'unknown'].includes(state.status)

  const canRun =
    ready && !changed && (retry || state?.status === 'ready' || state?.status === 'completed')

  async function request(command: WorldProcessingIPCRequest) {
    if (!send || !mounted.current || !verify() || (current.current && command.op !== 'cancel')) {
      return
    }
    const token: Pending = {
      op: command.op,
      requestId: command.op === 'run' ? command.request.requestId : undefined
    }
    current.current = token
    setPending(token)
    setProblem(undefined)
    const result = await send(command).catch(() => undefined)
    if (!mounted.current || signal.aborted || current.current !== token || !verify()) {
      return
    }
    current.current = null
    setPending(undefined)
    if (!result?.ok) {
      setState(undefined)
      setProblem(result?.reason ?? (command.op === 'state' ? 'unavailable' : 'error'))
      return
    }
    const next = result.state
    setState(next)
    setChoice(next.preference)
    if (command.op !== 'run') {
      return
    }
    if (
      result.draft &&
      next.status === 'completed' &&
      next.requestId === token.requestId &&
      next.runId &&
      next.preference &&
      state?.preference &&
      routeKey(next.preference) === routeKey(state.preference) &&
      fact &&
      propose
    ) {
      propose(
        suggestion(fact, result.draft, next.runId, next.preference.provider, next.preference.model)
      )
    } else if (result.draft || next.status === 'completed') {
      if (result.draft) {
        void send({ target, op: 'discard', proposalId: result.draft.proposalId }).catch(() => {})
      }
      setProblem('stale')
      setState(undefined)
    }
  }
  function refresh() {
    void request({ op: 'state', target })
  }
  function sendPassage() {
    if (!fact || !eligible || !state || !canRun) {
      return
    }
    const { source, start, end, title } = fact
    void request({
      op: 'run',
      target,
      title,
      ...(previous ? { previousRevisionId: previous } : {}),
      request: {
        requestId: createNonSecureContextUuid(),
        revision: state.revision,
        source,
        start,
        end
      }
    })
  }
  const loadSettings = useEffectEvent(refresh)
  useLayoutEffect(() => {
    mounted.current = true
    let active = true
    queueMicrotask(() => {
      if (active) {
        loadSettings()
      }
    })
    return () => {
      active = false
      mounted.current = false
      if (!current.current?.requestId) {
        current.current = null
      }
    }
  }, [])
  useLayoutEffect(() => {
    return () => {
      const id = current.current?.requestId
      if (id && !signal.aborted) {
        current.current = null
        void send?.({ op: 'cancel', target, requestId: id }).catch(() => {})
        if (mounted.current) {
          setPending(undefined)
          setState(undefined)
          setProblem('error')
        }
      }
    }
  }, [inputKey, send, signal, target])

  const progress =
    pending?.op === 'configure'
      ? labels.saving
      : pending?.op === 'run'
        ? labels.consent
        : pending?.op === 'cancel'
          ? labels.stopping
          : labels.pending
  const status =
    state?.status === 'ready' && !ready
      ? 'model'
      : state?.status === 'unavailable' && state.reason && state.reason !== 'host'
        ? state.reason
        : state?.status
  return (
    <div className="mt-2 min-w-0 space-y-3 px-1 pb-1 wrap-anywhere">
      <p className="text-settings-detail">{labels.info}</p>
      <Conversation target={target} labels={labels} />
      <p role="status" className="text-settings-detail">
        {!send
          ? labels.unavailable
          : pending
            ? progress
            : problem
              ? labels[problem]
              : status
                ? labels[status]
                : labels.pending}
        {pending?.requestId && (
          <>
            {' '}
            · {labels.request} <bdi>{pending.requestId}</bdi>
          </>
        )}
        {state?.runId && !pending && (
          <>
            {' '}
            · {labels.run} <bdi>{state.runId}</bdi>
          </>
        )}
      </p>
      {state && (
        <ModelChoice
          labels={labels}
          state={state}
          value={choice}
          change={setChoice}
          disabled={!!pending || running}
        />
      )}
      <div className="flex flex-wrap gap-2">
        {state && (changed || (ready && state.status === 'unavailable')) && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-auto min-h-8 max-w-full text-left whitespace-normal"
            disabled={!!pending || running}
            onClick={() =>
              void request({
                target,
                op: 'configure',
                preference: choice,
                revision: state.revision
              })
            }
          >
            {labels.save}
          </Button>
        )}
        {send && (
          <Button
            type="button"
            size="sm"
            className="h-auto min-h-8 max-w-full text-left whitespace-normal"
            variant="ghost"
            disabled={!!pending}
            onClick={refresh}
          >
            {labels.refresh}
          </Button>
        )}
        {requestId && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-auto min-h-8 max-w-full text-left whitespace-normal"
            onClick={() => void request({ target, op: 'cancel', requestId })}
          >
            {labels.stop}
          </Button>
        )}
      </div>
      {changed && <p className="text-xs text-muted-foreground">{labels.unsaved}</p>}
      {state &&
        canRun &&
        (fact && eligible && state.preference ? (
          <div className="min-w-0 space-y-2">
            <p>
              {labels.target} · <bdi>{routeName(state.preference)}</bdi>
            </p>
            <p className="text-settings-detail">{labels.share}</p>
            <blockquote className="border-l-2 pl-3 whitespace-pre-wrap">
              {fact.source.slice(fact.start, fact.end)}
            </blockquote>
            <Button
              type="button"
              className="h-auto min-h-8 max-w-full text-left whitespace-normal"
              size="sm"
              variant="outline"
              disabled={!!pending}
              onClick={sendPassage}
            >
              {retry ? labels.retry : labels.send}
            </Button>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">{fact ? labels.hint : labels.history}</p>
        ))}
    </div>
  )
}
