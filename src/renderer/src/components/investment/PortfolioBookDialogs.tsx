import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { BookInfo } from '../../../../shared/loupist/portfolio'
import { Button } from '../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '../ui/dialog'
import { Input } from '../ui/input'

export function CreatePortfolioDialog({
  open,
  busy,
  onOpenChange,
  onSubmit
}: {
  open: boolean
  busy: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (input: { name: string; mode: 'live' | 'paper'; bookId?: string }) => Promise<boolean>
}): React.JSX.Element {
  const t = useTranslate()
  const [name, setName] = useState('')
  const [mode, setMode] = useState<'live' | 'paper'>('live')
  const [showCustomId, setShowCustomId] = useState(false)
  const [bookId, setBookId] = useState('')

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) {
      setName('')
      setMode('live')
      setShowCustomId(false)
      setBookId('')
    }
    onOpenChange(nextOpen)
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent size="form">
        <DialogHeader>
          <DialogTitle size="compact">
            {t('investment.portfolioView.createTitle', 'Create portfolio')}
          </DialogTitle>
          <DialogDescription size="compact">
            {t(
              'investment.portfolioView.createDesc',
              'Choose a display name and whether this book tracks live holdings or paper trades.'
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (!name.trim() || busy) {
              return
            }
            void onSubmit({
              name: name.trim(),
              mode,
              ...(bookId.trim() ? { bookId: bookId.trim() } : {})
            }).then((created) => {
              if (!created) {
                return
              }
              setName('')
              setBookId('')
              setShowCustomId(false)
            })
          }}
        >
          <label className="grid gap-1.5 text-xs text-foreground">
            <span>{t('investment.portfolioView.nameLabel', 'Portfolio name')}</span>
            <Input
              autoFocus
              value={name}
              placeholder={t('investment.portfolioView.namePlaceholder', 'e.g. Core Equity')}
              onChange={(event) => setName(event.target.value)}
            />
          </label>

          <div className="space-y-1.5 text-xs">
            <span className="text-foreground">
              {t('investment.portfolioView.modeLabel', 'Mode')}
            </span>
            <div className="grid grid-cols-2 gap-1 rounded-md border border-border bg-muted/40 p-1">
              <Button
                type="button"
                size="sm"
                data-portfolio-mode="live"
                aria-pressed={mode === 'live'}
                variant={mode === 'live' ? 'outline' : 'ghost-muted'}
                onClick={() => setMode('live')}
              >
                {t('investment.chart.status.live', 'Live')}
              </Button>
              <Button
                type="button"
                size="sm"
                data-portfolio-mode="paper"
                aria-pressed={mode === 'paper'}
                variant={mode === 'paper' ? 'outline' : 'ghost-muted'}
                onClick={() => setMode('paper')}
              >
                {t('investment.programs.paper', 'Paper')}
              </Button>
            </div>
          </div>

          {showCustomId ? (
            <label className="grid gap-1.5 text-xs text-muted-foreground">
              <span>{t('investment.portfolioView.bookIdLabel', 'Book identifier (optional)')}</span>
              <Input
                value={bookId}
                placeholder={t('investment.portfolioView.bookIdPlaceholder', 'core-equity')}
                onChange={(event) => setBookId(event.target.value)}
              />
            </label>
          ) : (
            <button
              type="button"
              onClick={() => setShowCustomId(true)}
              className="text-2xs text-muted-foreground hover:text-foreground"
            >
              {t('investment.portfolioView.customIdToggle', 'Set custom identifier')}
            </button>
          )}

          <DialogFooter>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => handleClose(false)}
            >
              {t('investment.cancel', 'Cancel')}
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={!name.trim() || busy}
              data-portfolio-create-submit="true"
            >
              {t('investment.portfolioView.createConfirm', 'Create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function RenamePortfolioDialog({
  book,
  busy,
  onClose,
  onSubmit
}: {
  book: BookInfo | null
  busy: boolean
  onClose: () => void
  onSubmit: (book: BookInfo, name: string) => Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  const [name, setName] = useState(book?.name ?? '')

  return (
    <Dialog open={!!book} onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="form">
        <DialogHeader>
          <DialogTitle size="compact">
            {t('investment.portfolioView.renameTitle', 'Rename portfolio')}
          </DialogTitle>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (!book || !name.trim() || busy) {
              return
            }
            void onSubmit(book, name.trim())
          }}
        >
          <label className="grid gap-1.5 text-xs text-foreground">
            <span>{t('investment.portfolioView.nameLabel', 'Portfolio name')}</span>
            <Input autoFocus value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <DialogFooter>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onClose}>
              {t('investment.cancel', 'Cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={!name.trim() || busy}>
              {t('common.save', 'Save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
