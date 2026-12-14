import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import type { Position } from '../../../../shared/rpc-contract/loupist-params'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import { AccessControls, useWorkspaceData } from './WorkspaceData'

function Positions({ rows }: { rows: Position[] }) {
  return (
    <div className="divide-y divide-border">
      {rows.map((row) => (
        <div
          className="flex flex-wrap items-center justify-between gap-2 py-1.5"
          key={row.positionId}
        >
          <span>
            {row.name}{' '}
            <span className="text-muted-foreground">
              {row.market} · {row.positionId}
            </span>
          </span>
          <span className="font-mono tabular-nums">
            {row.quantity.value} {row.unit} {row.currency}
          </span>
        </div>
      ))}
    </div>
  )
}
export function WorkspaceBooks({ workspace }: { workspace: string }) {
  const data = useWorkspaceData(workspace, 'portfolio')
  const t = useTranslate()
  const { books, selector, busy, api, run } = data
  return (
    <div className="space-y-3 text-xs">
      <AccessControls data={data} sync />
      {books?.pending.map((p) => (
        <section key={p.id} className="space-y-2 rounded-lg border border-border bg-card p-3">
          <p className="font-medium">
            {p.frame.book} · {p.frame.stream} · {t('investment.data.review', 'Pending review')}
          </p>
          <details>
            <summary>
              {t('investment.data.before', 'Current positions')} ({p.before.length})
            </summary>
            <Positions rows={p.before} />
          </details>
          <p className="text-muted-foreground">
            {t('investment.data.after', 'Proposed positions')} ({p.after.length})
          </p>
          <Positions rows={p.after} />
          <details>
            <summary>{t('investment.data.frame', 'Full change')}</summary>
            <pre className="scrollbar-sleek max-h-60 overflow-auto whitespace-pre-wrap">
              {JSON.stringify(p.frame, null, 2)}
            </pre>
          </details>
          <Button
            size="xs"
            disabled={busy}
            onClick={() =>
              void run(async () =>
                api?.portfolio({
                  action: 'apply',
                  proposalId: p.id,
                  expectedRevision: p.frame.baseRevision,
                  selector,
                  requestId: createNonSecureContextUuid()
                })
              )
            }
          >
            {t('investment.data.apply', 'Apply changes')}
          </Button>
          <Button
            size="xs"
            variant="ghost"
            disabled={busy}
            onClick={() =>
              void run(async () =>
                api?.portfolio({
                  action: 'discard',
                  proposalId: p.id,
                  selector,
                  requestId: createNonSecureContextUuid()
                })
              )
            }
          >
            {t('investment.data.discard', 'Discard')}
          </Button>
        </section>
      ))}
      {books?.books.map((b) => (
        <section key={b.book} className="rounded-lg border border-border bg-card p-3">
          <p className="font-medium">
            {b.book} · {t('investment.data.revision', 'Revision')} {b.revision} · {b.stream}{' '}
            {b.stale ? t('investment.data.stale', 'Snapshot required') : ''}
          </p>
          <Positions rows={b.positions} />
        </section>
      ))}
    </div>
  )
}
