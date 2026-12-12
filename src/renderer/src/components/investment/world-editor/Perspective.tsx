import { useTranslate } from '@/i18n/use-translate'
import {
  reviewedQuantity,
  parseComparison,
  type Perspective
} from '../../../../../shared/lens-perspective'
import type { WorldFact, WorldRevision } from '../../../../../shared/world-editor'
import { Checkbox } from '../../ui/checkbox'
import { RadioGroup, RadioGroupItem } from '../../ui/radio-group'
import { Input } from '../../ui/input'

function eligible(rows: WorldRevision[], previous?: string) {
  const excluded = new Set<string>()
  let ancestor = previous
  while (ancestor && !excluded.has(ancestor)) {
    excluded.add(ancestor)
    ancestor = rows.find((row) => row.revisionId === ancestor)?.previousRevisionId
  }
  const candidates = new Set<string>()
  // History is newest first. Only an earlier version can be a prerequisite.
  for (const row of rows.toReversed()) {
    if (
      row.available &&
      row.lens?.when === 'supported' &&
      reviewedQuantity(row.source, row.start, row.end, row.lens.unit) &&
      !excluded.has(row.revisionId) &&
      row.lens.requires.every((id) => candidates.has(id))
    ) {
      candidates.add(row.revisionId)
    }
  }
  return candidates
}

export function validPerspective(
  fact: WorldFact,
  rows: WorldRevision[],
  validLabel: (s: string) => boolean,
  previous?: string
) {
  const p = fact.lens
  const parents = eligible(rows, previous)
  return (
    !p ||
    (validLabel(p.measurement) &&
      validLabel(p.unit) &&
      reviewedQuantity(fact.source, fact.start, fact.end, p.unit) &&
      !!parseComparison(p.support) &&
      (!p.counter || !!parseComparison(p.counter)) &&
      (p.when !== 'contradicted' || !!p.counter) &&
      p.requires.every((id) => parents.has(id)))
  )
}

const empty: WorldRevision[] = []
export function PerspectiveFields({
  value,
  change,
  rows = empty,
  previous
}: {
  value: Perspective
  change?: (p: Perspective) => void
  rows?: WorldRevision[]
  previous?: string
}) {
  const t = useTranslate()
  const names = {
    supported: t('investment.lensEditor.supported', 'Supported'),
    contradicted: t('investment.lensEditor.contradicted', 'Contradicted'),
    unmet: t('investment.lensEditor.unmet', 'Unmet')
  }
  const fields = {
    measurement: t('investment.lensEditor.measurement', 'Measurement and period'),
    unit: t('investment.lensEditor.unit', 'Unit'),
    support: t('investment.lensEditor.support', 'Support test'),
    counter: t('investment.lensEditor.counter', 'Counter test (optional)')
  }
  const choices = eligible(rows, previous)
  const ids = new Set([...choices, ...value.requires])
  return (
    <fieldset className="min-w-0 space-y-3">
      <legend className="font-medium">
        {t('investment.lensEditor.conditions', 'Lens display conditions')}
      </legend>
      <p className="text-settings-detail text-muted-foreground">
        {t(
          'investment.lensEditor.input',
          'You supply the text, title, measurement and unit. No provider verification. Enter the exact unit after the number in the source. Only the spelling is checked.'
        )}
      </p>
      <p className="text-settings-detail text-muted-foreground">
        {t(
          'investment.lensEditor.compare',
          'Compare the selection using >, < or = immediately followed by a decimal. Equality includes decimal places. A matching counter overrides support.'
        )}
      </p>
      <div className="grid gap-2 @md:grid-cols-2">
        {(['measurement', 'unit', 'support', 'counter'] as const).map((field) => (
          <label key={field} className="grid min-w-0 gap-1">
            {fields[field]}
            {change ? (
              <Input
                value={value[field] ?? ''}
                required={field !== 'counter'}
                onChange={(event) => {
                  const next = { ...value, [field]: event.target.value }
                  if (!next.counter) {
                    delete next.counter
                  }
                  change(next)
                }}
              />
            ) : (
              <bdi>{value[field] ?? '—'}</bdi>
            )}
          </label>
        ))}
      </div>
      <p>{t('investment.lensEditor.showWhen', 'Show the relationship when')}</p>
      {change ? (
        <RadioGroup
          layout="inline"
          aria-label={t('investment.lensEditor.outcome', 'Display outcome')}
          value={value.when}
          onValueChange={(when) => {
            if (when === 'supported' || when === 'contradicted' || when === 'unmet') {
              change({ ...value, when })
            }
          }}
        >
          {(['supported', 'contradicted', 'unmet'] as const).map((when) => (
            <label key={when} className="flex items-center gap-1">
              <RadioGroupItem value={when} />
              {names[when]}
            </label>
          ))}
        </RadioGroup>
      ) : (
        <p>{names[value.when]}</p>
      )}
      {!!ids.size && (
        <p className="text-settings-detail text-muted-foreground">
          {t(
            'investment.lensEditor.required',
            'All selected perspectives must be supported. Their evidence and upstream citations will be included.'
          )}
        </p>
      )}
      {[...ids].map((id) => {
        const row = rows.find((r) => r.revisionId === id)
        const checked = value.requires.includes(id)
        return (
          <label key={id} className="flex min-w-0 items-start gap-2">
            {change && (
              <Checkbox
                checked={checked}
                disabled={!checked && value.requires.length >= 15}
                onCheckedChange={(on) =>
                  change({
                    ...value,
                    requires:
                      on === true
                        ? [...value.requires, id]
                        : value.requires.filter((item) => item !== id)
                  })
                }
              />
            )}
            <span className="min-w-0 wrap-anywhere">
              {row && (
                <bdi>
                  {row.title} · {row.from} → {row.to} · {row.source.slice(row.start, row.end)}{' '}
                  {row.lens?.unit} ·{' '}
                </bdi>
              )}
              {change && !choices.has(id) && (
                <>
                  {t('investment.lensEditor.unavailable', 'Unavailable revision, deselect it')}{' '}
                  ·{' '}
                </>
              )}
              {id}
            </span>
          </label>
        )
      })}
    </fieldset>
  )
}
