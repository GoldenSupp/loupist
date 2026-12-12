import { useLayoutEffect, useRef } from 'react'
import type { WorldEdit, WorldFact, WorldRevision } from '../../../../../shared/world-editor'
import { Checkbox } from '../../ui/checkbox'
import { FactFields, Preview } from '../world-editor/Fact'
import type { Labels } from '../world-editor/labels'
import type { EditorSession } from '../world-editor/session'
import { Processor } from './Processor'
import { Provenance, type useSuggestion } from './proposal'
import { useProcessingLabels } from './labels'

export function DraftReview({
  session,
  world,
  editing,
  suggestion,
  previous,
  fact,
  rows,
  labels,
  retry,
  include,
  setInclude,
  busy,
  change,
  review,
  cancel
}: {
  session: EditorSession
  world: boolean
  editing: boolean
  suggestion: ReturnType<typeof useSuggestion>
  previous?: string
  fact: WorldFact
  rows: WorldRevision[]
  labels: Labels
  retry?: WorldEdit
  include: boolean
  setInclude: (include: boolean) => void
  busy: boolean
  change: (fact: WorldFact) => void
  review: () => void
  cancel: () => void
}) {
  const copy = useProcessingLabels()
  const value = suggestion.value
  const region = useRef<HTMLDivElement>(null)
  const lastProposal = useRef(value?.proposalId)
  useLayoutEffect(() => {
    const changed = lastProposal.current !== value?.proposalId
    lastProposal.current = value?.proposalId
    if (changed && editing && document.activeElement === document.body) {
      region.current?.querySelector<HTMLElement>(value ? '[role="status"]' : 'button')?.focus()
    }
  }, [editing, value])
  function processor(eligible: boolean) {
    if (!world) {
      return null
    }
    return (
      <div ref={region} className="min-w-0">
        {value ? (
          <Provenance original={value.original} fact={value.fact} reject={suggestion.reject} />
        ) : (
          <Processor
            session={session}
            fact={fact}
            eligible={eligible}
            previous={previous}
            propose={suggestion.set}
          />
        )}
      </div>
    )
  }
  return (
    <>
      {previous && (
        <p className="text-xs">
          {labels.previous} · {previous}
        </p>
      )}
      {editing ? (
        <FactFields
          rows={rows}
          previous={previous}
          processor={processor}
          fact={value?.fact ?? fact}
          labels={labels}
          change={(next) => suggestion.update(next, fact, change)}
          review={review}
          cancel={cancel}
        />
      ) : (
        <>
          {value && <Provenance original={value.original} fact={value.fact} />}
          {retry?.op === 'save' && retry.proposalId && <p>{copy.retrySave}</p>}
          <Preview fact={retry?.op === 'save' ? retry : (value?.fact ?? fact)} labels={labels} />
          {retry?.op === 'save' && retry.available && <p>{labels.retryInclude}</p>}
          <label className="flex items-start gap-2">
            <Checkbox
              checked={include}
              disabled={busy || (retry?.op === 'save' && !retry.available)}
              onCheckedChange={(checked) => setInclude(checked === true)}
            />
            {labels.include}
          </label>
          <p className="text-settings-detail text-muted-foreground">{labels.draftHint}</p>
        </>
      )}
    </>
  )
}
