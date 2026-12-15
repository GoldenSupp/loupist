import { useState } from 'react'
import { Code2, Plus, Trash2 } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { ScriptRecord } from '../../../../shared/chart-script/contracts'
import { Button } from '../ui/button'
import { CommandItem } from '../ui/command'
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
  const [deleting, setDeleting] = useState<string>()
  function choose(item: Entry, mode: 'edit' | 'attach' | 'delete') {
    if (busy) {
      return
    }
    const { slug, versionHash: expectedHash } = item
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
          setDeleting(undefined)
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
  return items.map((item) => {
    const {
      slug,
      author,
      manifest: { name, overlay }
    } = item
    return (
      <div key={slug} className="hidden flex-wrap items-center has-[[cmdk-item]]:flex">
        <CommandItem
          className="min-w-0 flex-1"
          value={slug}
          keywords={[name]}
          selection="palette"
          forceMount={deleting === slug}
          disabled={busy || limit || !!deleting}
          onSelect={() => choose(item, 'attach')}
        >
          <Plus className="size-3.5" />
          <span className="min-w-0 flex-1 truncate">{name}</span>
          {author === 'agent' && <AgentBadge />}
          <span className="max-w-32 truncate font-mono text-2xs text-muted-foreground">{slug}</span>
          <span className="hidden text-xs text-muted-foreground sm:inline">
            {overlay
              ? t('investment.study.overlay', 'Overlay')
              : t('investment.study.newPane', 'New pane')}
          </span>
        </CommandItem>
        <StudyAction
          label={t('investment.script.edit', 'Edit {{name}} code', { name })}
          disabled={busy || !!deleting}
          onClick={() => choose(item, 'edit')}
        >
          <Code2 className="size-3.5" />
        </StudyAction>
        <StudyAction
          label={t('investment.script.delete', 'Delete {{name}}', { name })}
          disabled={busy || !!deleting}
          onClick={() => setDeleting(slug)}
        >
          <Trash2 className="size-3.5" />
        </StudyAction>
        {deleting === slug && (
          <div
            className="flex w-full items-center gap-2 px-2 py-1"
            onKeyDown={(e) => e.stopPropagation()}
          >
            <p className="flex-1 text-xs text-muted-foreground">
              {t(
                'investment.script.confirm',
                'Remove this script from My Scripts? Charts and citations keep their copies.'
              )}
            </p>
            <Button
              variant="ghost"
              size="toolbar"
              disabled={busy}
              onClick={() => setDeleting(undefined)}
            >
              {t('investment.cancel', 'Cancel')}
            </Button>
            <Button
              variant="destructive"
              size="toolbar"
              disabled={busy}
              onClick={() => choose(item, 'delete')}
            >
              {t('investment.script.remove', 'Delete')}
            </Button>
          </div>
        )}
      </div>
    )
  })
}
