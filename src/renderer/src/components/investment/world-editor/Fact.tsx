import { useTranslate } from '@/i18n/use-translate'
import { PerspectiveFields, validPerspective } from './Perspective'
import { useId, useRef, useState } from 'react'
import { validFieldLabel } from '../../../../../shared/portfolio/desktop'
import {
  WORLD_LABEL_BYTES,
  WORLD_SOURCE_BYTES,
  type WorldFact,
  type WorldRevision
} from '../../../../../shared/world-editor'
import { Button } from '../../ui/button'
import { Input } from '../../ui/input'
import { Textarea } from '../../ui/textarea'
import type { Labels } from './labels'

const bytes = (value: string) => new TextEncoder().encode(value).length
function validLabel(value: string) {
  return validFieldLabel(value) && bytes(value) <= WORLD_LABEL_BYTES
}
function validSource(value: string) {
  return (
    value.isWellFormed() &&
    !!value.trim() &&
    bytes(value) <= WORLD_SOURCE_BYTES &&
    !/[\p{Cc}\p{Cf}]/u.test(value.replace(/[\n\r\t]/g, ''))
  )
}

export function factOf({
  title,
  source,
  start,
  end,
  from,
  relation,
  to,
  lens
}: WorldFact): WorldFact {
  return { title, source, start, end, from, relation, to, ...(lens ? { lens } : {}) }
}

export const blank: WorldFact = {
  title: '',
  source: '',
  start: 0,
  end: 0,
  from: '',
  relation: '',
  to: ''
}

export function newDraft(lens: boolean, row?: WorldRevision) {
  if (row) {
    return { fact: factOf(row), previousRevisionId: row.revisionId }
  }
  const fact: WorldFact = lens
    ? {
        ...blank,
        lens: { measurement: '', unit: '', support: '', requires: [], when: 'supported' }
      }
    : blank
  return { fact }
}

function Passage({ fact, labels }: { fact: WorldFact; labels: Labels }) {
  const t = useTranslate()
  return (
    <blockquote className="space-y-1 border-l-2 pl-3">
      <p className="text-xs text-muted-foreground">
        {labels.quote} ·{' '}
        {t('investment.worldEditor.offsets', 'UTF-16 [{{start}}, {{end}})', {
          start: fact.start,
          end: fact.end
        })}
      </p>
      <p className="whitespace-pre-wrap">{fact.source.slice(fact.start, fact.end)}</p>
    </blockquote>
  )
}

export function Preview({ fact, labels }: { fact: WorldFact; labels: Labels }) {
  return (
    <div className="min-w-0 space-y-3">
      <dl className="grid min-w-0 gap-2 @md:grid-cols-3">
        {(['from', 'relation', 'to'] as const).map((field, index) => (
          <div key={field} className="min-w-0">
            <dt className="text-xs text-muted-foreground">
              {index > 0 && <span aria-hidden>→ </span>}
              {labels[field]}
            </dt>
            <dd dir="auto" className="font-medium whitespace-pre-wrap">
              {fact[field]}
            </dd>
          </div>
        ))}
      </dl>
      <p className="whitespace-pre-wrap">
        {labels.name} · <bdi>{fact.title}</bdi>
      </p>
      <Passage fact={fact} labels={labels} />
      {fact.lens && <PerspectiveFields value={fact.lens} />}
      <details>
        <summary className="cursor-pointer text-settings-detail">{labels.source}</summary>
        <p className="mt-2 whitespace-pre-wrap">{fact.source}</p>
      </details>
    </div>
  )
}

export function FactFields({
  rows,
  previous,
  processor,
  fact,
  change,
  labels,
  review,
  cancel
}: {
  fact: WorldFact
  rows: WorldRevision[]
  previous?: string
  processor?: (eligible: boolean) => React.ReactNode
  change: (fact: WorldFact) => void
  labels: Labels
  review: () => void
  cancel: () => void
}) {
  const t = useTranslate()
  const complete = validPerspective(fact, rows, validLabel, previous)
  const source = useRef<HTMLTextAreaElement>(null)
  const help = useId()
  const [invalidSelection, setInvalidSelection] = useState(false)
  const hasQuote = fact.start < fact.end
  const fields = ['title', 'from', 'relation', 'to'] as const
  const invalidText = !!fact.source && !validSource(fact.source)
  const invalid = invalidText || fields.some((key) => !!fact[key] && !validLabel(fact[key]))
  function select() {
    const node = source.current
    if (!node || node.value !== fact.source) {
      return
    }
    const { selectionStart: start, selectionEnd: end } = node
    const passage = fact.source.slice(start, end)
    const ok = passage.isWellFormed() && !!passage.trim()
    setInvalidSelection(!ok)
    change({ ...fact, start: ok ? start : 0, end: ok ? end : 0 })
    if (!ok) {
      node.focus()
    }
  }
  function field(key: (typeof fields)[number]) {
    return (
      <label className="grid min-w-0 gap-1">
        {key === 'title' ? labels.name : labels[key]}
        <Input
          required
          value={fact[key]}
          aria-invalid={!!fact[key] && !validLabel(fact[key])}
          onChange={(event) => change({ ...fact, [key]: event.target.value })}
        />
        <span className="text-xs text-muted-foreground">
          {bytes(fact[key])} / {WORLD_LABEL_BYTES} {labels.bytes}
        </span>
      </label>
    )
  }
  return (
    <>
      <p className="text-settings-detail text-muted-foreground">{labels.limit}</p>
      {field('title')}
      <label className="grid min-w-0 gap-1">
        {labels.source}
        <Textarea
          required
          rows={5}
          ref={source}
          value={fact.source}
          aria-describedby={help}
          aria-invalid={invalidText || invalidSelection}
          onChange={(event) => {
            setInvalidSelection(false)
            change({ ...fact, source: event.target.value, start: 0, end: 0 })
          }}
        />
        <span className="text-xs text-muted-foreground">
          {bytes(fact.source)} / {WORLD_SOURCE_BYTES} {labels.bytes}
        </span>
      </label>
      <p id={help} className="text-settings-detail text-muted-foreground">
        {labels.passage}
      </p>
      <Button size="sm" type="button" variant="outline" onClick={select}>
        {labels.use}
      </Button>
      {invalidSelection && (
        <p role="alert" className="text-destructive">
          {labels.invalidPassage}
        </p>
      )}
      <div role="status">{hasQuote && <Passage fact={fact} labels={labels} />}</div>
      {processor?.(hasQuote && !invalidText && validLabel(fact.title))}
      <div className="grid min-w-0 gap-2 @md:grid-cols-3">
        {field('from')}
        {field('relation')}
        {field('to')}
      </div>
      {fact.lens && (
        <PerspectiveFields
          value={fact.lens}
          rows={rows}
          previous={previous}
          change={(lens) => change({ ...fact, lens })}
        />
      )}
      {!complete && (
        <p role="status" className="text-settings-detail text-muted-foreground">
          {t(
            'investment.lensEditor.invalid',
            'Check the full decimal, measurement, unit, comparisons and required revisions.'
          )}
        </p>
      )}
      {invalid && (
        <p role="alert" className="text-destructive">
          {labels.invalid}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          type="button"
          disabled={!complete || invalid || !hasQuote || fields.some((key) => !fact[key])}
          onClick={review}
        >
          {labels.review}
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={cancel}>
          {labels.cancel}
        </Button>
      </div>
    </>
  )
}
