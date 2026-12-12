import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { validFieldLabel, type KnowledgeFields } from '../../../../shared/portfolio/desktop'
import {
  blankDesign,
  viewKeys,
  type SettingsSnapshot,
  type SettingsCommand,
  type ViewDesign
} from '../../../../shared/portfolio/knowledge-settings'
import type { InvestmentModel } from './investment-context'
import type { PaperPane } from './paper-session'
import { refreshViews } from './registered-views'
import { openSetup } from './settings-session'

type Form = {
  id: string
  route: NonNullable<Awaited<ReturnType<typeof openSetup>>>
  snapshot: SettingsSnapshot
  design: ViewDesign
}
function privateFields(saved: ViewDesign | null) {
  const fields: KnowledgeFields = {}
  if (saved?.world.enabled && saved.world.label) {
    fields.world = saved.world.label
  }
  if (saved?.lens.enabled && saved.lens.label) {
    fields.lens = saved.lens.label
  }
  return fields
}

export function usePrivateSettings({ model, pane }: { model: InvestmentModel; pane: PaperPane }) {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState<Form | null>(null)
  const [status, setStatus] = useState('')
  const active = useRef<AbortController | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const unavailable = t(
    'investment.settingsUnavailable',
    'Settings unavailable. Reopen this chat to check the saved revision.'
  )
  const sessions = model.sessions.filter(
    ({ id }) => model.scope.kind === 'project' || model.scope.agent?.chatSessionId === id
  )
  const fields = privateFields(form?.snapshot.current ?? null)
  const valid =
    form &&
    viewKeys.every((key) => !form.design[key].label || validFieldLabel(form.design[key].label))
  function release() {
    const previous = active.current
    active.current = null
    previous?.abort()
  }
  useLayoutEffect(() => release, [])
  function close() {
    release()
    setForm(null)
    setOpen(false)
    setBusy(false)
    setStatus('')
    trigger.current?.focus({ preventScroll: true })
  }
  function begin() {
    release()
    const lifetime = new AbortController()
    active.current = lifetime
    lifetime.signal.addEventListener(
      'abort',
      () => {
        if (active.current === lifetime) {
          active.current = null
          setForm(null)
          setBusy(false)
          setStatus(unavailable)
        }
      },
      { once: true }
    )
    setBusy(true)
    setForm(null)
    setStatus('')
    return lifetime
  }
  async function choose(id: string, initialize?: KnowledgeFields) {
    const lifetime = begin()
    try {
      const route = await openSetup(model, pane, id, lifetime)
      if (!route || lifetime.signal.aborted) {
        lifetime.abort()
        return
      }
      if (initialize) {
        const outcome = await route.fields(initialize)
        if (active.current === lifetime) {
          setStatus(
            outcome === 'committed'
              ? t('investment.privateSaved', 'Private field configuration saved.')
              : outcome === 'declined'
                ? t('investment.privateDeclined', 'Setup declined. A private draft may remain.')
                : unavailable
          )
        }
      } else {
        const snapshot = await route.settings({ op: 'read' })
        if (active.current === lifetime && snapshot && snapshot !== 'cancelled') {
          setForm({
            id,
            route,
            snapshot,
            design: snapshot.draft ?? snapshot.current ?? blankDesign()
          })
          setBusy(false)
          return
        }
      }
    } catch {
      if (active.current === lifetime) {
        setStatus(unavailable)
      }
    }
    if (active.current === lifetime && initialize) {
      release()
      setBusy(false)
    }
    lifetime.abort()
  }
  async function run(command: SettingsCommand) {
    const lifetime = active.current
    if (!form || !lifetime || busy) {
      return
    }
    setBusy(true)
    setStatus('')
    try {
      const snapshot = await form.route.settings(command)
      if (active.current === lifetime) {
        if (!snapshot) {
          lifetime.abort()
        } else if (snapshot === 'cancelled') {
          setStatus(t('investment.settingsCancelled', 'No changes saved.'))
        } else {
          setForm({
            ...form,
            snapshot,
            design: snapshot.draft ?? snapshot.current ?? blankDesign()
          })
          setStatus(
            command.op === 'save'
              ? t('investment.viewsSaved', 'Private view settings saved.')
              : command.op === 'draft'
                ? t('investment.draftSaved', 'Draft saved for this chat.')
                : command.op === 'discard'
                  ? t('investment.draftDiscarded', 'Draft discarded.')
                  : t('investment.reloaded', 'Saved settings reloaded.')
          )
        }
      }
    } catch {
      lifetime.abort()
    }
    if (command.op === 'save') {
      refreshViews(model.scope)
    }
    if (active.current === lifetime) {
      setBusy(false)
    }
  }
  const base = form?.snapshot.serial ?? 0
  return {
    open,
    setOpen,
    form,
    setForm,
    busy,
    status,
    trigger,
    sessions,
    fields,
    valid,
    close,
    choose,
    run,
    base
  }
}
