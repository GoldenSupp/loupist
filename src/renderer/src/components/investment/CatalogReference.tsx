import { useRef, useState } from 'react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { CatalogAsset } from '../../../../shared/asset-catalog'
import { Button } from '../ui/button'
import type { InvestmentModel } from './investment-context'
import { ChatDraft, SessionChoices } from './SessionChoices'

function referenceLines(t: Translate, candidate: CatalogAsset) {
  const {
    name,
    ticker,
    exchCode,
    marketSector,
    securityType,
    figi,
    compositeFIGI,
    shareClassFIGI
  } = candidate
  const market = exchCode
    ? t('investment.marketCode', 'OpenFIGI market code {{code}}', { code: exchCode })
    : t('investment.unknownMarket', 'Market unspecified')
  const level =
    figi === compositeFIGI
      ? t('investment.composite', 'Market composite')
      : figi === shareClassFIGI
        ? t('investment.shareClass', 'Share class')
        : null
  return [
    [ticker, name].filter(Boolean).join(' · '),
    [market, marketSector, securityType].filter(Boolean).join(' · '),
    [level, `FIGI ${figi}`].filter(Boolean).join(' · ')
  ]
}

export function CandidateSummary({ candidate }: { candidate: CatalogAsset }) {
  const t = useTranslate()
  const [title, details, identifier] = referenceLines(t, candidate)
  return (
    <span className="grid min-w-0 gap-0.5 text-xs font-normal text-muted-foreground">
      <bdi className="text-sm font-medium text-foreground">{title}</bdi>
      <bdi>{details}</bdi>
      <bdi>{identifier}</bdi>
    </span>
  )
}

export function CatalogReference({
  model,
  candidate
}: {
  model: InvestmentModel
  candidate: CatalogAsset
}) {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState<string | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const session = model.sessions.find((item) => item.id === target)
  const source = t('investment.localCandidate', 'Local OpenFIGI candidate · {{date}}', {
    date: candidate.retrievedAt.slice(0, 10)
  })
  const text = [source, ...referenceLines(t, candidate)].join('\n')
  function close() {
    setOpen(false)
    setTarget(null)
    trigger.current?.focus()
  }
  return (
    <div
      className="min-w-0 space-y-2 border-l-2 pl-3"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation()
          event.preventDefault()
          close()
        }
      }}
    >
      <p className="text-xs text-muted-foreground">{source}</p>
      <CandidateSummary candidate={candidate} />
      <Button
        ref={trigger}
        variant="outline"
        size="toolbar"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
      >
        {t('investment.referenceChat', 'Use reference in chat')}
      </Button>
      {open && !session && (
        <SessionChoices
          sessions={model.sessions}
          choose={(id) => {
            setTarget(id)
            trigger.current?.focus()
          }}
          cancel={close}
        />
      )}
      {open && session && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">{session.label}</p>
          <ChatDraft
            key={JSON.stringify([session.id, text])}
            model={model}
            session={session}
            text={text}
          />
          <Button size="toolbar" variant="ghost" onClick={close}>
            {t('investment.close', 'Close')}
          </Button>
        </div>
      )}
    </div>
  )
}
