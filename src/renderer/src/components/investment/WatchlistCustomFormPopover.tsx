import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'

const CONTROL_CHAR_RE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u

export function isValidWatchField(value: string): boolean {
  return value.length <= 256 && value.isWellFormed() && !CONTROL_CHAR_RE.test(value)
}

export function WatchlistCustomFormPopover({
  disabled,
  busy,
  initialQuery,
  onAddCustom
}: {
  disabled: boolean
  busy: boolean
  initialQuery: string
  onAddCustom: (fields: { name: string; market: string; currency: string }) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [market, setMarket] = useState('')
  const [currency, setCurrency] = useState('')

  const valid = !!name.trim() && [name, market, currency].every(isValidWatchField)

  const submit = (event: React.FormEvent): void => {
    event.preventDefault()
    if (!valid) {
      return
    }
    onAddCustom({
      name: name.trim(),
      market: market.trim(),
      currency: currency.trim()
    })
    setName('')
    setMarket('')
    setCurrency('')
    setOpen(false)
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next && initialQuery && !name) {
          setName(initialQuery)
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button type="button" size="toolbar" variant="outline" disabled={disabled || busy}>
          <Plus />
          {t('investment.watchCustomAdd', 'Custom')}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" tone="panel" className="w-72">
        <form onSubmit={submit} className="space-y-3 p-3 text-xs">
          <div className="font-medium text-foreground">
            {t('investment.watchCustomTitle', 'Add custom or unlisted asset')}
          </div>
          <label className="grid gap-1 text-muted-foreground">
            <span>{t('investment.watchCustomName', 'Asset or company name')}</span>
            <Input
              autoComplete="off"
              maxLength={256}
              required
              placeholder={t('investment.watchCustomNamePlaceholder', 'e.g. LEENO Industrial')}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1 text-muted-foreground">
              <span>{t('investment.watchCustomExchange', 'Exchange (optional)')}</span>
              <Input
                autoComplete="off"
                maxLength={256}
                placeholder={t('investment.watchCustomExchangePlaceholder', 'e.g. KOSDAQ')}
                value={market}
                onChange={(event) => setMarket(event.target.value)}
              />
            </label>
            <label className="grid gap-1 text-muted-foreground">
              <span>{t('investment.watchCustomCurrency', 'Currency (optional)')}</span>
              <Input
                autoComplete="off"
                maxLength={256}
                placeholder={t('investment.watchCustomCurrencyPlaceholder', 'e.g. KRW')}
                value={currency}
                onChange={(event) => setCurrency(event.target.value)}
              />
            </label>
          </div>
          <div className="flex justify-end gap-1.5 pt-1">
            <Button type="button" size="xs" variant="ghost" onClick={() => setOpen(false)}>
              {t('investment.cancel', 'Cancel')}
            </Button>
            <Button type="submit" size="xs" variant="default" disabled={!valid || busy}>
              {t('investment.addShort', 'Add')}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  )
}
