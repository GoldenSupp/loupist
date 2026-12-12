import { useTranslate } from '@/i18n/use-translate'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { validFieldLabel } from '../../../../shared/portfolio/desktop'
import { blankDesign, viewKeys } from '../../../../shared/portfolio/knowledge-settings'
import { usePrivateSettings } from './use-private-settings'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { Input } from '../ui/input'
import { SecuritySurface } from '../ui/security-surface'
import type { InvestmentModel } from './investment-context'
import type { PaperPane } from './paper-session'
import { viewLabels } from './investment-labels'
export function PrivateKnowledgeSetup({
  model,
  pane
}: {
  model: InvestmentModel
  pane: PaperPane
}) {
  const t = useTranslate()
  const labels = viewLabels(t)
  const {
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
  } = usePrivateSettings({ model, pane })
  return (
    <SecuritySurface>
      <section
        className="space-y-3"
        onKeyDown={(event) => {
          if (
            open &&
            event.key === 'Escape' &&
            !event.defaultPrevented &&
            !isImeOwnedKeyboardEvent(event)
          ) {
            event.preventDefault()
            event.stopPropagation()
            if (!event.repeat) {
              close()
            }
          }
        }}
      >
        <Button
          type="button"
          ref={trigger}
          size="sm"
          variant="outline"
          aria-expanded={open}
          onClick={() => (open ? close() : setOpen(true))}
        >
          {t('investment.privateViews', 'Private view settings')}
        </Button>
        {open && (
          <div className="space-y-3 rounded-lg border p-3">
            <p className="text-settings-detail text-muted-foreground">
              {t(
                'investment.viewScope',
                'Optional. Choose a local chat open beside Setup. Applied views belong to this project or standalone bot. Drafts stay with the selected chat. Saving does not share sources, approve edits, run jobs or contact a model.'
              )}
            </p>
            <fieldset disabled={busy} className="grid min-w-0 grid-cols-1 gap-3">
              {!form ? (
                <>
                  {!sessions.length && (
                    <p>
                      {t(
                        'investment.noSessions',
                        'Open a chat in this workspace from the tab bar, then return here.'
                      )}
                    </p>
                  )}
                  {sessions.map(({ id, label }) => (
                    <Button
                      type="button"
                      key={id}
                      variant="outline"
                      size="sm"
                      className="min-w-0 max-w-full justify-self-start"
                      onClick={() => void choose(id)}
                    >
                      <span className="truncate">
                        {t('investment.openSettings', 'Open settings with {{name}}', {
                          name: label
                        })}
                      </span>
                    </Button>
                  ))}
                </>
              ) : (
                <>
                  <p>
                    {t('investment.savedRevision', 'Saved revision {{revision}}', {
                      revision: form.snapshot.revision
                    })}
                    {' · '}
                    {form.snapshot.current?.mode === 'off'
                      ? t('investment.off', 'Knowledge views off')
                      : viewKeys
                          .filter((key) => form.snapshot.current?.[key].enabled)
                          .map((key) => labels[key])
                          .join(' · ') ||
                        (form.snapshot.current
                          ? t('investment.emptyViews', 'Empty setup')
                          : t('investment.unconfigured', 'No knowledge views configured'))}
                  </p>
                  {form.snapshot.draft && (
                    <p role="status">
                      {form.snapshot.draftBy === 'agent'
                        ? t(
                            'investment.agentDraft',
                            'Agent proposal for review. Nothing has been applied.'
                          )
                        : t('investment.yourDraft', 'Reviewing your saved chat draft.')}
                      {form.snapshot.draftBase !== form.snapshot.revision &&
                        ` ${t(
                          'investment.staleDraft',
                          'The current settings changed after this draft. Compare before replacing them.'
                        )}`}
                    </p>
                  )}
                  <p className="text-settings-detail text-muted-foreground">
                    {t(
                      'investment.optionalLabels',
                      'Choose any views or leave them all clear for an empty setup. Labels are optional, one line up to 256 UTF-8 bytes each.'
                    )}
                  </p>
                  {viewKeys.map((key) => {
                    const choice = form.design[key]
                    function edit(next: typeof choice) {
                      if (form) {
                        setForm({
                          ...form,
                          design: { ...form.design, mode: 'configured', [key]: next }
                        })
                      }
                    }
                    return (
                      <div key={key} className="grid gap-2">
                        <label className="flex items-center gap-2">
                          <Checkbox
                            checked={choice.enabled}
                            onCheckedChange={(checked) =>
                              edit({ ...choice, enabled: checked === true })
                            }
                          />
                          {labels[key]}
                        </label>
                        <label className="grid gap-1 text-settings-detail">
                          {t('investment.fieldLabel', '{{view}} label', { view: labels[key] })}
                          <Input
                            autoComplete="off"
                            maxLength={256}
                            value={choice.label}
                            onChange={(event) => edit({ ...choice, label: event.target.value })}
                            aria-invalid={!!choice.label && !validFieldLabel(choice.label)}
                          />
                        </label>
                      </div>
                    )
                  })}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={!valid}
                      onClick={() =>
                        void run({
                          op: 'save',
                          base,
                          design: { ...form.design, mode: 'configured' }
                        })
                      }
                    >
                      {t('investment.applyViews', 'Review and apply views')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!valid}
                      onClick={() =>
                        void run({
                          op: 'draft',
                          base,
                          design: { ...form.design, mode: 'configured' }
                        })
                      }
                    >
                      {t('investment.saveDraft', 'Save draft')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void run({ op: 'read' })}
                    >
                      {t('investment.reloadSettings', 'Reload saved settings and draft')}
                    </Button>
                    {form.snapshot.draft && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void run({ op: 'discard', base })}
                      >
                        {t('investment.discardDraft', 'Discard draft')}
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void run({ op: 'save', base, design: blankDesign('off') })}
                    >
                      {t('investment.turnOff', 'Turn off all views')}
                    </Button>
                  </div>
                  {(fields.world || fields.lens) && (
                    <>
                      <p className="text-settings-detail text-muted-foreground">
                        {t(
                          'investment.separateStorage',
                          'For a new private knowledge store only. Review access separately using saved World or Lens labels. Unsaved edits will close.'
                        )}
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void choose(form.id, fields)}
                      >
                        {t('investment.reviewFields', 'Review private field storage')}
                      </Button>
                    </>
                  )}
                </>
              )}
            </fieldset>
            <Button type="button" size="sm" variant="ghost" onClick={close}>
              {form || busy
                ? t('investment.cancelSettings', 'Cancel edits')
                : t('investment.skipViews', 'Skip')}
            </Button>
          </div>
        )}
        {(busy || status) && (
          <p role="status" className="text-settings-detail text-muted-foreground">
            {busy ? t('investment.privatePending', 'Waiting for the local review…') : status}
          </p>
        )}
      </section>
    </SecuritySurface>
  )
}
