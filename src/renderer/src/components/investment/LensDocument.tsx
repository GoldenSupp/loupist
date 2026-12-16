import { useState } from 'react'
import { MessageSquarePlus } from 'lucide-react'
import { viewLabels } from './investment-labels'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import type { InvestmentModel } from './investment-context'
import type { LensPage, LensRules, LensSuggestion } from '../../../../shared/loupist/lens-page'
import type { LensRequest } from '../../../../shared/loupist/lens-request'
import type { LensDraft } from './investment-state'
import type { LensDetail, LensRow, LensCall } from './lens-api'
import { Badge } from '../ui/badge'
import { Switch } from '../ui/switch'
import { Textarea } from '../ui/textarea'
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs'
import { WorldAskAgentBox } from './world-canvas/WorldAskAgentBox'
import { LensHistory, LensDiff, LensSuggestionBanner } from './LensRevision'
import { LensPageEditor } from './LensPageEditor'
import { LensCompareMatrix } from './LensCompareMatrix'
export function LensDocument({
  model,
  head,
  page,
  rules,
  detail,
  pending,
  readOnly,
  disabled,
  draft,
  stale,
  discard,
  save,
  change,
  write,
  mode,
  setMode,
  revision,
  setRevision,
  reset,
  request,
  refresh,
  follow,
  pages,
  suggestions,
  onCitation
}: {
  model: InvestmentModel
  head: LensPage | LensRules
  page?: LensPage
  rules?: LensRules
  detail?: LensDetail
  pending: boolean
  readOnly: boolean
  disabled: boolean
  draft?: LensDraft
  stale: boolean
  discard: () => void
  save: () => void
  change: (body: string) => void
  write: (req: LensRequest, after?: () => void) => Promise<void>
  mode: string
  setMode: (mode: string) => void
  revision?: number
  setRevision: (revision: number) => void
  reset: number
  request: LensCall
  refresh: () => void
  follow: (url: string) => void
  pages: LensRow[]
  suggestions: LensSuggestion[]
  onCitation: (id: string) => void
}) {
  const [asking, setAsking] = useState(false)
  const t = useTranslate()
  const key = page?.id ?? 'rules'
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 dir="auto" className="text-xl font-semibold">
          {page?.title ?? t('investment.wiki.rules', 'My Rules')}
        </h2>
        {rules && (
          <label className="flex items-center gap-2 text-xs">
            {rules.enabled ? t('investment.wiki.on', 'On') : t('investment.wiki.off', 'Off')}
            <Switch
              aria-label={t('investment.wiki.rules', 'My Rules')}
              checked={rules.enabled}
              disabled={disabled}
              onCheckedChange={(enabled) =>
                void write({
                  action: 'rules.toggle',
                  input: { enabled, expectedRevision: rules.revision }
                })
              }
            />
          </label>
        )}
        {page && !page.restricted && !readOnly && (
          <Button
            size="xs"
            variant="outline"
            onClick={() => setAsking(!asking)}
            aria-expanded={asking}
          >
            <MessageSquarePlus />
            {t('investment.wiki.ask', 'Ask Agent')}
          </Button>
        )}
      </header>
      {draft && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="mr-auto text-muted-foreground">
            {t('investment.wiki.unsaved', 'Unsaved draft')}
          </span>
          <Button variant="ghost" size="xs" disabled={pending} onClick={discard}>
            {t('investment.wiki.discard', 'Discard draft')}
          </Button>
          <Button size="xs" disabled={stale || pending || readOnly} onClick={save}>
            {t('investment.wiki.save', 'Save')}
          </Button>
        </div>
      )}
      {stale && draft && (
        <div className="space-y-2 text-xs">
          <p>
            {t(
              'investment.wiki.changed',
              'The saved text changed. Review what your draft would replace.'
            )}
          </p>
          <LensDiff before={head.body} after={draft.body} />
          <Button
            variant="outline"
            size="xs"
            disabled={pending || readOnly}
            onClick={() => model.actions.lensDraft(key, { ...draft, revision: head.revision })}
          >
            {t('investment.wiki.rebase', 'Keep draft for the next save')}
          </Button>
        </div>
      )}
      {rules && (
        <>
          <p className="text-xs text-muted-foreground">
            {t(
              'investment.wiki.rulesInfo',
              'When on, agents use these instructions in new turns with Knowledge enabled. Save edits before switching on or off.'
            )}
          </p>
          <Textarea
            aria-label={t('investment.wiki.instructions', 'Markdown instructions')}
            variant="code"
            className="min-h-80"
            readOnly={pending}
            value={draft?.body ?? rules.body}
            onChange={(e) => change(e.target.value)}
          />
        </>
      )}
      {page && detail && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <bdi>{page.id}</bdi>
            <span>v{page.revision}</span>
            {readOnly ? (
              <Badge variant="compactOutline">{t('investment.wiki.readonly', 'Read only')}</Badge>
            ) : (
              page.restricted && (
                <Badge variant="compactOutline">
                  {t('investment.wiki.private', 'Hidden from agents')}
                </Badge>
              )
            )}
            {[...new Map(detail.bindings.map((b) => [b.key, b])).values()].map((binding) =>
              binding.localWorldId?.startsWith('import:') ? (
                <Badge key={binding.key} variant="compactOutline">
                  {binding.displayLabel} · {t('investment.wiki.import', 'Imported')}
                </Badge>
              ) : binding.status === 'bound' && binding.localWorldId ? (
                <Button
                  key={binding.key}
                  size="inlineText"
                  variant="link"
                  onClick={() =>
                    model.openObject({
                      kind: 'world',
                      viewId: 'entity',
                      objectId: binding.localWorldId ?? ''
                    })
                  }
                >
                  {viewLabels(t).world} · {binding.displayLabel}
                </Button>
              ) : (
                <Badge key={binding.key} variant="compactOutline">
                  {binding.key} ·{' '}
                  {binding.status === 'ambiguous'
                    ? t('investment.wiki.ambiguous', 'Ambiguous')
                    : t('investment.wiki.unbound', 'Unbound')}
                </Badge>
              )
            )}
          </div>
          {asking && (
            <WorldAskAgentBox
              model={model}
              draftText={t(
                'investment.wiki.prompt',
                'Read the saved Lens page {{link}} and review what has changed since its latest revision.',
                { link: `loupist:lens/${page.id}` }
              )}
              onClose={() => setAsking(false)}
            />
          )}
          <Tabs value={mode} onValueChange={setMode}>
            <TabsList size="segmented">
              <TabsTrigger value="document">
                {t('investment.wiki.document', 'Document')}
              </TabsTrigger>
              <TabsTrigger value="compare">{t('investment.wiki.compare', 'Compare')}</TabsTrigger>
              <TabsTrigger value="history">{t('investment.wiki.history', 'History')}</TabsTrigger>
            </TabsList>
          </Tabs>
          {mode === 'document' ? (
            <>
              {suggestions
                .filter((s) => s.pageId === key)
                .map((s) => (
                  <LensSuggestionBanner
                    key={s.id}
                    page={page}
                    suggestion={s}
                    busy={disabled}
                    resolve={(accept) =>
                      void write({
                        action: 'suggestion.resolve',
                        id: s.id,
                        expectedRevision: page.revision,
                        input: { accept }
                      })
                    }
                  />
                ))}
              <LensPageEditor
                key={JSON.stringify([key, draft?.revision ?? head.revision, reset])}
                body={draft?.body ?? head.body}
                pages={pages}
                citations={detail.citations}
                readOnly={readOnly || pending}
                onChange={change}
                onLink={follow}
                onCitation={onCitation}
              />
            </>
          ) : mode === 'history' ? (
            <LensHistory
              detail={detail}
              selected={revision}
              onSelect={setRevision}
              busy={disabled}
              restore={(input) =>
                void write(
                  {
                    action: 'page.patch',
                    id: key,
                    expectedRevision: page.revision,
                    input
                  },
                  () => setMode('document')
                )
              }
            />
          ) : (
            <LensCompareMatrix key={key} {...{ detail, request, refresh }} readOnly={disabled} />
          )}
        </>
      )}
    </>
  )
}
