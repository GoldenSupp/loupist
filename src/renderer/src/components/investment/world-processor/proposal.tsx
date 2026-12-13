import { useState } from 'react'
import type { WorldEdit, WorldFact, WorldProposal } from '../../../../../shared/world-editor'
import type { WorldProcessingDraft } from '../../../../../shared/world-processing-ipc'
import type { EditorSession } from '../world-editor/session'
import { Button } from '../../ui/button'
import { routeName } from './Settings'
import { useProcessingLabels } from './labels'

export type Suggestion = {
  original: WorldProposal
  proposalId: string
  fact: WorldFact
}

export function useSuggestion(session: EditorSession | null) {
  const [value, set] = useState<Suggestion>()
  function reject() {
    if (value && session && !session.signal.aborted) {
      void window.api
        .worldProcessing?.({ target: session.target, op: 'discard', proposalId: value.proposalId })
        .catch(() => {})
    }
    set(undefined)
  }
  function update(fact: WorldFact, manual: WorldFact, change: (fact: WorldFact) => void) {
    if (!value) {
      change(fact)
      return
    }
    const { title, source, start, end } = fact
    if (
      title !== manual.title ||
      source !== manual.source ||
      start !== manual.start ||
      end !== manual.end
    ) {
      reject()
      change({ ...manual, title, source, start, end })
      return
    }
    set({ ...value, fact })
  }
  function attach(edit?: WorldEdit): WorldEdit | undefined {
    if (!value || edit?.op !== 'save') {
      return edit
    }
    return { ...edit, ...value.fact, proposalId: value.proposalId }
  }
  return { value, set, reject, update, attach }
}

export function suggestion(
  fact: WorldFact,
  draft: WorldProcessingDraft,
  runId: string,
  provider: string,
  model: string
): Suggestion {
  const { proposalId, from, relation, to } = draft
  return {
    proposalId,
    original: { from, relation, to, runId, provider, model, edited: false },
    fact: { ...fact, from, relation, to }
  }
}

export function Provenance({
  original,
  fact,
  reject
}: {
  original: WorldProposal
  fact: WorldFact
  reject?: () => void
}) {
  const labels = useProcessingLabels()
  const edited =
    original.edited ||
    original.from !== fact.from ||
    original.relation !== fact.relation ||
    original.to !== fact.to
  return (
    <div className="min-w-0 space-y-2 rounded-md border border-dashed border-status-warning-border bg-status-warning-background/30 p-3 text-settings-detail">
      <p
        role="status"
        tabIndex={reject ? -1 : undefined}
        className="focus-visible:ring-2 focus-visible:ring-ring"
      >
        {labels.suggestion} · <bdi>{routeName(original)}</bdi> · {labels.run}{' '}
        <bdi>{original.runId}</bdi>
      </p>
      <p dir="ltr" className="whitespace-pre-wrap font-medium text-foreground">
        <bdi>{original.from}</bdi> → <bdi>{original.relation}</bdi> → <bdi>{original.to}</bdi>
      </p>
      {edited && <p>{labels.edited}</p>}
      {reject && (
        <>
          <p className="text-muted-foreground">{labels.review}</p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-auto min-h-8 max-w-full whitespace-normal"
            onClick={reject}
          >
            {labels.reject}
          </Button>
        </>
      )}
    </div>
  )
}
