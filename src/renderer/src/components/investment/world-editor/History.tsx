import type { WorldEdit, WorldRevision } from '../../../../../shared/world-editor'
import { Button } from '../../ui/button'
import { Provenance } from '../world-processor/proposal'
import { Preview } from './Fact'
import type { Labels } from './labels'

export const wrap = 'h-auto min-h-8 max-w-full text-left whitespace-normal'

export function History({
  labels,
  rows,
  retry,
  draft,
  discard,
  revise,
  resume,
  begin,
  inspect
}: {
  labels: Labels
  rows: WorldRevision[]
  retry?: WorldEdit
  draft: boolean
  discard: () => void
  revise: () => void
  resume: () => void
  begin: () => void
  inspect: (row: WorldRevision) => void
}) {
  return (
    <>
      {retry && (
        <p role="alert" className="text-settings-detail">
          {labels.inspect}
        </p>
      )}
      {draft ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" className={wrap} onClick={resume}>
            {retry?.op === 'save' ? labels.review : labels.resume}
          </Button>
          {retry?.op === 'save' && (
            <Button type="button" size="sm" variant="outline" className={wrap} onClick={revise}>
              {labels.revise}
            </Button>
          )}
          <Button type="button" size="sm" variant="ghost" className={wrap} onClick={discard}>
            {labels.discard}
          </Button>
        </div>
      ) : (
        <Button type="button" size="sm" onClick={begin}>
          {labels.new}
        </Button>
      )}
      {!rows.length && <p>{labels.empty}</p>}
      <ul className="space-y-1">
        {rows.map((row) => (
          <li key={row.revisionId}>
            <Button
              type="button"
              size="sm"
              variant="ghost-inset"
              className={`${wrap} w-full justify-start`}
              onClick={() => inspect(row)}
            >
              <span className="min-w-0">
                <bdi>{row.title}</bdi> · {row.recordedAt} ·{' '}
                {row.available ? labels.included : labels.excluded}
                {row.current && ` · ${labels.current}`}
                <span className="block text-xs text-muted-foreground">{row.revisionId}</span>
              </span>
            </Button>
          </li>
        ))}
      </ul>
    </>
  )
}

export function Revision({
  labels,
  selected,
  receipt,
  removing,
  draft,
  correct,
  remove,
  back
}: {
  labels: Labels
  selected: WorldRevision
  receipt?: WorldEdit
  removing: boolean
  draft: boolean
  correct: () => void
  remove: () => void
  back: () => void
}) {
  return (
    <>
      {receipt && (
        <p role="status">
          {receipt.op === 'save' ? labels.saved : labels.removed} · {labels.receipt}{' '}
          {receipt.requestId}
        </p>
      )}
      <p className="text-settings-detail">
        {selected.revisionId} · {selected.recordedAt} ·{' '}
        {selected.available ? labels.included : labels.excluded}
      </p>
      {selected.previousRevisionId && (
        <p className="text-xs">
          {labels.previous} · {selected.previousRevisionId}
        </p>
      )}
      <Preview labels={labels} fact={selected} />
      {selected.proposal && <Provenance original={selected.proposal} fact={selected} />}
      {!removing ? (
        <div className="flex flex-wrap gap-2">
          {selected.current && !draft && (
            <Button type="button" size="sm" className={wrap} onClick={correct}>
              {labels.correction}
            </Button>
          )}
          {selected.available && !draft && (
            <Button type="button" size="sm" variant="outline" className={wrap} onClick={remove}>
              {labels.remove}
            </Button>
          )}
          <Button type="button" size="sm" variant="ghost" className={wrap} onClick={back}>
            {labels.back}
          </Button>
        </div>
      ) : (
        <p>{labels.confirmRemove}</p>
      )}
    </>
  )
}
