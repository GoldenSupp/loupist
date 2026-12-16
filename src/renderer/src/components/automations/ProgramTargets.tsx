import { useEffect, useState } from 'react'
import { ChartCandlestick, Link2, Wallet } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import type { Definition } from '../../../../shared/rpc-contract/program-params'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { SecuritySurface } from '../ui/security-surface'

type Targets = NonNullable<Definition['targets']>
export type ProgramTarget = Targets[number]
const empty: Targets = []
const key = (target: ProgramTarget) => `${target.kind}:${target.id}`

async function choices(selector: string) {
  const [charts, portfolio] = await Promise.all([
    window.api.assets!.chart({ selector, objectId: 'list', command: { action: 'list' } }),
    window.api.loupist!.portfolio({
      selector,
      action: 'list',
      requestId: createNonSecureContextUuid()
    })
  ])
  return [
    ...(charts.summaries ?? []).map(({ id, name }) => ({
      target: { kind: 'chart', id } as const,
      name
    })),
    ...portfolio.books.map(({ book, name }) => ({
      target: { kind: 'portfolio', id: book } as const,
      name
    }))
  ]
}

export function ProgramTargets({
  selector,
  value = empty,
  disabled,
  willStop,
  onSave
}: {
  selector: string
  value?: Targets
  disabled: boolean
  willStop?: boolean
  onSave: (targets: Targets) => void
}) {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [available, setAvailable] = useState<Awaited<ReturnType<typeof choices>> | null>()
  const [draft, setDraft] = useState<Targets>([])
  useEffect(() => {
    if (!open) {
      return
    }
    let cancelled = false
    void choices(selector).then(
      (options) => {
        if (!cancelled) {
          setAvailable(options)
        }
      },
      () => {
        if (!cancelled) {
          setAvailable(null)
        }
      }
    )
    return () => {
      cancelled = true
    }
  }, [selector, open])
  const options = new Map(value.map((target) => [key(target), { target, name: target.id }]))
  for (const choice of available ?? []) {
    options.set(key(choice.target), choice)
  }
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setDraft(value)
        setAvailable(undefined)
        setOpen(next)
      }}
    >
      <PopoverTrigger asChild>
        <Button type="button" size="xs" variant="ghost" disabled={disabled}>
          <Link2 className="size-3.5" />
          {t('investment.programs.links', 'Link charts and portfolios')}
          {value.length > 0 && (
            <span className="tabular-nums text-muted-foreground">{value.length}</span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 popover-wheel-scroll">
        <SecuritySurface>
          <div className="space-y-2 text-xs">
            {available === null ? (
              <p role="alert">
                {t('investment.programs.linkError', 'Could not load charts and portfolios.')}
              </p>
            ) : available === undefined ? (
              <p>{t('investment.programs.loading', 'Loading…')}</p>
            ) : !options.size ? (
              <p>
                {t(
                  'investment.programs.noTargets',
                  'Save a chart or create a portfolio to link it here.'
                )}
              </p>
            ) : (
              <div className="max-h-56 overflow-y-auto scrollbar-sleek">
                {[...options.values()].map(({ target, name }) => {
                  const checked = draft.some((item) => key(item) === key(target))
                  const Icon = target.kind === 'chart' ? ChartCandlestick : Wallet
                  return (
                    <label
                      key={key(target)}
                      className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-accent"
                    >
                      <Checkbox
                        size="sm"
                        checked={checked}
                        disabled={!checked && draft.length >= 32}
                        onCheckedChange={(next) =>
                          setDraft(
                            next
                              ? [...draft, target]
                              : draft.filter((item) => key(item) !== key(target))
                          )
                        }
                      />
                      <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="break-all">
                        {name}
                        {name !== target.id && (
                          <span className="ml-1 text-muted-foreground">{target.id}</span>
                        )}
                      </span>
                    </label>
                  )
                })}
              </div>
            )}
            {willStop && (
              <p className="text-muted-foreground">
                {t(
                  'investment.programs.linkWarning',
                  'Saving links stops the program and turns off Auto-start.'
                )}
              </p>
            )}
            <div className="flex justify-end gap-1">
              <Button type="button" size="xs" variant="ghost" onClick={() => setOpen(false)}>
                {t('investment.programs.cancel', 'Cancel')}
              </Button>
              <Button
                type="button"
                size="xs"
                disabled={disabled || !available || JSON.stringify(draft) === JSON.stringify(value)}
                onClick={() => {
                  onSave(draft)
                  setOpen(false)
                }}
              >
                {t('investment.programs.saveLinks', 'Save links')}
              </Button>
            </div>
          </div>
        </SecuritySurface>
      </PopoverContent>
    </Popover>
  )
}

export function ProgramTargetChips({
  targets,
  disabled,
  open
}: {
  targets?: Targets
  disabled: boolean
  open: (target: ProgramTarget) => void
}) {
  return (
    <>
      {targets?.map((target) => {
        const Icon = target.kind === 'chart' ? ChartCandlestick : Wallet
        return (
          <Button
            key={key(target)}
            type="button"
            size="xs"
            variant="outline"
            disabled={disabled}
            className="max-w-full rounded-full"
            onClick={() => open(target)}
          >
            <Icon className="size-3.5" />
            <span className="truncate">{target.id}</span>
          </Button>
        )
      })}
    </>
  )
}
