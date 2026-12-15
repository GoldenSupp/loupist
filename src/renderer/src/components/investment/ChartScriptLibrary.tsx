import { useState } from 'react'
import { Code2, Plus, Trash2 } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { ScriptRecord } from '../../../../shared/chart-script/contracts'
import { Button } from '../ui/button'
import { CommandItem } from '../ui/command'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '../ui/dialog'
import { DialogCancel } from '../ui/dialog-parts'
import { SecuritySurface } from '../ui/security-surface'
import { AgentBadge, StudyAction } from './ChartStudyActions'
import type { ChartScriptTarget } from './chart-script-editor'
import type { RunChart } from './chart-studies'

type Entry = Omit<ScriptRecord, 'source'>

export function ChartScriptLibrary({
  items,
  run,
  busy,
  setBusy,
  limit,
  layoutRevision,
  edit,
  close,
  fail,
  remove
}: {
  items: Entry[]
  run: RunChart
  busy: boolean
  setBusy: (busy: boolean) => void
  limit: boolean
  layoutRevision: number
  edit: (target: ChartScriptTarget) => void
  close: () => void
  fail: (message: string) => void
  remove: (slug: string) => void
}) {
  const t = useTranslate()
  const [deleting, setDeleting] = useState<Entry>()
  function choose(item: Entry, mode: 'edit' | 'attach' | 'delete') {
    if (busy) {
      return
    }
    const { slug, versionHash: expectedHash } = item
    setDeleting(undefined)
    setBusy(true)
    fail('')
    run(
      mode === 'edit'
        ? { action: 'script-get', slug }
        : mode === 'delete'
          ? { action: 'script-delete', slug, expectedHash }
          : { action: 'script-attach', slug, expectedHash, layoutRevision },
      ({ script: result }) => {
        setBusy(false)
        if (result?.diagnostic) {
          const { line, col, message } = result.diagnostic
          fail(`${line}:${col} · ${message}`)
        } else if (mode === 'edit' && result?.script) {
          const { source, versionHash } = result.script
          edit({ slug, source, versionHash })
        } else if (mode === 'delete') {
          remove(slug)
        } else {
          close()
        }
      },
      (message) => {
        setBusy(false)
        fail(message)
      }
    )
  }
  return (
    <>
      {items.map((item) => {
        const {
          slug,
          author,
          manifest: { name, overlay }
        } = item
        return (
          <SecuritySurface key={slug}>
            <div className="hidden items-center has-[[cmdk-item]]:flex">
              <CommandItem
                className="min-w-0 flex-1"
                value={slug}
                keywords={[name]}
                selection="palette"
                disabled={busy || limit}
                onSelect={() => choose(item, 'attach')}
              >
                <Plus className="size-3.5" />
                <span className="min-w-0 flex-1 truncate">{name}</span>
                {author === 'agent' && <AgentBadge />}
                <span className="max-w-32 truncate font-mono text-2xs text-muted-foreground">
                  {slug}
                </span>
                <span className="hidden text-xs text-muted-foreground sm:inline">
                  {overlay
                    ? t('investment.study.overlay', 'Overlay')
                    : t('investment.study.newPane', 'New pane')}
                </span>
              </CommandItem>
              <StudyAction
                label={t('investment.script.edit', 'Edit {{name}} code', { name })}
                disabled={busy}
                onClick={() => choose(item, 'edit')}
              >
                <Code2 className="size-3.5" />
              </StudyAction>
              <StudyAction
                label={t('investment.script.delete', 'Delete {{name}}', { name })}
                disabled={busy}
                onClick={() => setDeleting(item)}
              >
                <Trash2 className="size-3.5" />
              </StudyAction>
            </div>
          </SecuritySurface>
        )
      })}
      {deleting && (
        <Dialog open onOpenChange={(open) => !open && setDeleting(undefined)}>
          <DialogContent
            size="form"
            surface="security"
            initialFocus="cancel"
            onKeyDown={(event) => event.stopPropagation()}
          >
            <DialogHeader>
              <DialogTitle className="wrap-anywhere">
                {t('investment.script.delete', 'Delete {{name}}', { name: deleting.manifest.name })}
              </DialogTitle>
              <DialogDescription>
                <span className="mb-2 block font-mono wrap-anywhere">{deleting.slug}</span>
                {t(
                  'investment.script.confirm',
                  'Remove this script from My Scripts? Charts and citations keep their copies.'
                )}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogCancel variant="ghost">{t('investment.cancel', 'Cancel')}</DialogCancel>
              <Button
                variant="destructive"
                size="sm"
                disabled={busy}
                onClick={() => choose(deleting, 'delete')}
              >
                {t('investment.script.remove', 'Delete')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
