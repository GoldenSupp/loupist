import { toast } from 'sonner'
import { useRef, useState } from 'react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid as uuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import type { Source } from '../../../../shared/loupist/bridge'
import type { ImportPreview, ImportTicket } from '../../../../shared/loupist/import'
import { Button } from '../ui/button'
import { SecuritySurface } from '../ui/security-surface'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import type { useWorkspaceData } from './WorkspaceData'

type Data = ReturnType<typeof useWorkspaceData>

export function ImportFile({ data, source }: { data: Data; source?: Source }) {
  const t = useTranslate()
  const input = useRef<HTMLInputElement>(null)
  const disabled = data.busy || !data.hub || source?.status === 'unavailable'
  return (
    <>
      <input
        hidden
        type="file"
        accept=".csv,.json"
        ref={input}
        disabled={disabled}
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (!file) {
            return
          }
          void data.run(async () => {
            if (file.size > 1048576) {
              throw new Error('frame_too_large')
            }
            const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
              await file.arrayBuffer()
            )
            const result = await data.api?.knowledge({
              action: 'ingest',
              requestId: uuid(),
              selector: data.selector,
              source: source?.id,
              input: text
            })
            if (result && typeof result === 'object' && 'status' in result) {
              if (result.status === 'committed') {
                toast.success(t('investment.import.committedToast', 'Imported data into World.'))
              } else if (result.status === 'incomplete') {
                toast.info(
                  t(
                    'investment.import.reviewNeededToast',
                    'Some rows need review before saving to World.'
                  )
                )
              }
            }
            return result
          })
        }}
      />
      <Button
        size="xs"
        variant="outline"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        {source
          ? t('investment.import.export', 'Import MCP file')
          : t('investment.import.file', 'Import CSV or JSON')}
      </Button>
    </>
  )
}

export function ConnectorControls({ source, data }: { source: Source; data: Data }) {
  const t = useTranslate()
  return (
    <SecuritySurface>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={String(source.rank ?? 30)}
          disabled={data.busy || source.status === 'unavailable'}
          onValueChange={(value) => {
            void data.run(async () =>
              data.api?.knowledge({
                selector: data.selector,
                requestId: uuid(),
                action: 'setRank',
                source: source.id,
                rank: value === '40' ? 40 : value === '15' ? 15 : 30
              })
            )
          }}
        >
          <SelectTrigger
            size="xs"
            aria-label={`${t('investment.import.authority', 'Source authority')} · ${source.name}`}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="15">{t('investment.import.low', 'Low secondary')} · 15</SelectItem>
            <SelectItem value="30">
              {t('investment.import.standard', 'Standard connector')} · 30
            </SelectItem>
            <SelectItem value="40">
              {t('investment.import.verified', 'Verified dataset')} · 40
            </SelectItem>
          </SelectContent>
        </Select>
        <ImportFile data={data} source={source} />
      </div>
    </SecuritySurface>
  )
}

export function ImportDetails({ preview }: { preview: ImportPreview }) {
  const t = useTranslate()
  const locale = new Intl.Locale(useIntlLocale()).maximize()
  const lang = locale.language === 'zh' ? `zh-${locale.script}` : locale.language
  const { batch, conflicts } = preview
  return (
    <div className="space-y-2">
      <p>
        {t('investment.import.authority', 'Source authority')} · {batch.authorityRank} ·{' '}
        {t('investment.import.restricted', 'Restricted origin retained')}
      </p>
      {batch.chart && (
        <p>
          {t('investment.import.chart', 'New chart')} · <bdi>{batch.chart.symbol}</bdi> ·{' '}
          {batch.chart.tf} · {batch.chart.bars.length}
        </p>
      )}
      {batch.identityReview.length > 0 && (
        <p>
          {t('investment.import.ambiguous', 'Check the issuer or listing')} ·{' '}
          <bdi>{batch.identityReview.join(', ')}</bdi>
        </p>
      )}
      {batch.blocks.length > 0 && (
        <p>
          {t(
            'investment.import.incomplete',
            'Preview only. Check the subject, period, number and units before importing again.'
          )}
        </p>
      )}
      <div className="scrollbar-sleek max-h-64 divide-y overflow-auto rounded-md border">
        {batch.figures.map(
          (
            { subject, observation, label, period, pointer, row, start, end, power, rawValue },
            i
          ) => {
            const name = subject.aliases.find((a) => a.lang === lang)?.name ?? subject.name
            const m = observation.measurement
            const currency = typeof m.denomination === 'string' ? '' : m.denomination.currency
            return (
              <div key={`${row}:${start}:${end}:${pointer}`} className="space-y-1 p-2 break-words">
                <div className="flex flex-wrap justify-between gap-x-3 font-medium">
                  <span>
                    <bdi>{name}</bdi> {subject.symbol} · <bdi>{label}</bdi> · {period}
                  </span>
                  <span className="break-all tabular-nums">
                    {observation.value.value} {currency} {m.unit === 'money' ? '' : m.unit}
                  </span>
                </div>
                <p className="text-muted-foreground">
                  {m.metric} · <bdi>{m.measurementScope}</bdi> · <bdi>{m.basis}</bdi> ·{' '}
                  {t('investment.import.scale', '{{value}} × 10', { value: rawValue })}
                  <sup>{power}</sup> · #{row} <bdi>{pointer}</bdi> [{start}, {end})
                </p>
                {conflicts[i] && (
                  <p className="font-medium">
                    {t('investment.import.conflict', 'Conflicting value')} ·{' '}
                    {conflicts[i]?.replaceAll('_', ' ')}
                  </p>
                )}
              </div>
            )
          }
        )}
        {batch.blocks.map((block) => (
          <pre key={block} className="p-2 text-2xs whitespace-pre-wrap break-all">
            {block}
          </pre>
        ))}
        {batch.chart && (
          <pre className="p-2 text-2xs">
            {batch.chart.bars.map((b) => JSON.stringify(b)).join('\n')}
          </pre>
        )}
      </div>
    </div>
  )
}

export function ImportReview({ data, ticket }: { data: Data; ticket: ImportTicket }) {
  const t = useTranslate()
  const [preview, setPreview] = useState<ImportPreview>()
  const { selector, api, run, busy } = data
  const request = () => ({ selector, requestId: uuid(), ref: ticket.id })
  const connector = data.hub?.sources.find((s) => s.id === ticket.connector)
  const valid = preview && (!ticket.connector || preview.batch.authorityRank === connector?.rank)
  return (
    <SecuritySurface>
      <section className="space-y-2 rounded-lg border bg-card p-3 text-xs">
        <p className="font-medium">
          {t('investment.import.review', 'Review import')} ·{' '}
          {t('investment.import.bytes', '{{size}} bytes', { size: ticket.bytes })} ·{' '}
          {ticket.connector ? (
            <bdi>
              {connector?.name} ({ticket.connector})
            </bdi>
          ) : (
            t('investment.import.unverified', 'Unverified input')
          )}
        </p>
        <p className="font-mono text-2xs break-all text-muted-foreground">
          {t('investment.import.digest', 'SHA-256 digest')} {ticket.digest}
        </p>
        {valid && <ImportDetails preview={preview} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            size="xs"
            disabled={busy}
            variant="ghost"
            onClick={() =>
              void run(async () => api?.knowledge({ ...request(), action: 'discardImport' }))
            }
          >
            {t('investment.holdingDiscard', 'Discard')}
          </Button>
          <Button
            size="xs"
            disabled={busy}
            variant="outline"
            onClick={() =>
              void run(async () => {
                setPreview(undefined)
                setPreview(await api?.knowledge({ ...request(), action: 'previewImport' }))
              })
            }
          >
            {t('investment.import.preview', 'Preview')}
          </Button>
          {valid && !!(preview.batch.figures.length || preview.batch.chart) && (
            <Button
              size="xs"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  setPreview(undefined)
                  await api?.knowledge({
                    ...request(),
                    action: 'approveImport',
                    review: preview.review
                  })
                })
              }
            >
              {preview.batch.chart
                ? t('investment.import.approveChart', 'Create chart')
                : t('investment.import.approveWorld', 'Approve World import')}
            </Button>
          )}
        </div>
      </section>
    </SecuritySurface>
  )
}
