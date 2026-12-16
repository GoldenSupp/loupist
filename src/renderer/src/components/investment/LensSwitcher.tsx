import { useEffect, useState } from 'react'
import { FileText, Search } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { keybindingMatchesAction } from '../../../../shared/keybindings/matching'
import { useShortcutKeyDetails } from '@/lib/keyboard/useShortcutLabel'
import { Button } from '../ui/button'
import { ShortcutKeyCombo } from '../ui/ShortcutKeyCombo'
import { CommandDialog, CommandInput, CommandList, CommandItem, CommandEmpty } from '../ui/command'
import { pageList, useLensRead, type LensCall, type LensLibraryPage } from './lens-api'
import { useKindNames } from './LensLibrary'

type Props = {
  active: boolean
  request: LensCall
  pages: LensLibraryPage[]
  version: number
  select: (id: string) => void
}

export function LensSwitcher({ active, request, pages, version, select }: Props) {
  const t = useTranslate()
  const names: Record<string, string> = useKindNames()
  const shortcut = useShortcutKeyDetails('worktree.palette')
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  useEffect(() => {
    if (!active) {
      setOpen(false)
      return
    }
    function toggle(event: Event) {
      if (!open && document.querySelector('[role="dialog"][data-state="open"]')) {
        return
      }
      event.preventDefault()
      setOpen((value) => !value)
    }
    function keydown(event: KeyboardEvent) {
      const { keybindings, activeModal } = useAppStore.getState()
      if (
        activeModal === 'none' &&
        !event.defaultPrevented &&
        !event.repeat &&
        !event.isComposing &&
        event.target instanceof Element &&
        (event.target.closest('[data-lens-wiki], [data-lens-switcher]') ||
          event.target.matches('section:has([data-lens-wiki])')) &&
        keybindingMatchesAction('worktree.palette', event, getShortcutPlatform(), keybindings)
      ) {
        toggle(event)
        if (event.defaultPrevented) {
          event.stopImmediatePropagation()
        }
      }
    }
    window.addEventListener('loupist:toggle-lens-switcher', toggle)
    addAppKeyListener('keydown', keydown)
    return () => {
      window.removeEventListener('loupist:toggle-lens-switcher', toggle)
      removeAppKeyListener('keydown', keydown)
    }
  }, [active, open])
  useEffect(() => {
    if (!open) {
      setQuery('')
      setDebounced('')
      return
    }
    const timer = setTimeout(() => setDebounced(query.trim()), 180)
    return () => clearTimeout(timer)
  }, [open, query])
  const results = useLensRead(debounced, version, () =>
    pageList(request, { action: 'search', query: debounced })
  )
  const term = query.trim().normalize('NFKC').toLowerCase()
  const matches = term
    ? pages.filter((p) =>
        [p.title, p.id, ...p.aliases, ...p.tags].some((s) =>
          s.normalize('NFKC').toLowerCase().includes(term)
        )
      )
    : pages
  const searched = debounced === query.trim() ? results : undefined
  const rows = new Map([...matches, ...(searched?.data ?? [])].map((p) => [p.id, p]))
  const ambiguous = new Set(pages.filter((page) => page.ambiguous).map((page) => page.id))
  const label = t('investment.wiki.search', 'Find pages')
  return (
    <>
      <Button
        variant="ghost-muted-inset"
        size="xs"
        className="min-w-0 max-w-60 flex-1 justify-start"
        aria-label={label}
        onClick={() => setOpen(true)}
      >
        <Search />
        <span className="truncate">{label}</span>
        <ShortcutKeyCombo {...shortcut} size="compact" className="ml-auto hidden @md:inline-flex" />
      </Button>
      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title={label}
        description={t('investment.wiki.pages', 'Lens pages')}
        shouldFilter={false}
      >
        <CommandInput
          data-lens-switcher=""
          value={query}
          maxLength={512}
          onValueChange={setQuery}
          placeholder={label}
        />
        <CommandList>
          <div className="p-2">
            {searched?.error ? (
              <p role="alert" className="p-2 text-xs text-destructive">
                {t('investment.wiki.searchFailed', 'Search unavailable. Try again.')}
              </p>
            ) : (
              <CommandEmpty>
                {term && !searched
                  ? t('investment.wiki.loading', 'Opening Lens…')
                  : t('investment.wiki.noResults', 'No matching pages.')}
              </CommandEmpty>
            )}
            {[...rows.values()].map((page) => (
              <CommandItem
                key={page.id}
                value={page.id}
                selection="palette"
                onSelect={() => {
                  setOpen(false)
                  select(page.id)
                }}
              >
                <FileText className="text-muted-foreground" />
                <span className="min-w-0">
                  <bdi className="block truncate">{page.title}</bdi>
                  {ambiguous.has(page.id) && (
                    <span className="block font-mono text-xs text-muted-foreground wrap-anywhere">
                      {page.id}
                    </span>
                  )}
                </span>
                <span className="ml-auto text-xs text-muted-foreground">{names[page.kind]}</span>
              </CommandItem>
            ))}
          </div>
        </CommandList>
      </CommandDialog>
    </>
  )
}
