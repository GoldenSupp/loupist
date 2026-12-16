// @protected-copy scope=file
import { z } from 'zod'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import { useTranslate } from '@/i18n/use-translate'
import { DialogDisclosure, DialogWarning } from '../ui/dialog-parts'
import { useLensRead, type LensCall } from './lens-api'

const list = lazyZodSchema(() => z.array(z.unknown()))
const collection = lazyZodSchema(() =>
  z.object({
    entities: z.array(z.object({ name: z.string() })),
    facts: list,
    observations: list
  })
)
const lensFile = lazyZodSchema(() =>
  z.object({
    pages: z.array(z.object({ title: z.string() })),
    citations: list,
    checks: list,
    revisions: list.optional(),
    rules: z.object({ body: z.string() }).optional()
  })
)

export function FilePreview({ text, domain }: { text: string; domain: 'lens' | 'world' }) {
  const t = useTranslate()
  const content = z.object({ payload: z.unknown() }).parse(JSON.parse(text)).payload
  const lens = domain === 'lens' ? lensFile.parse(content) : undefined
  const world = domain === 'world' ? collection.parse(content) : undefined
  return (
    <div className="space-y-2 text-xs">
      <h3 className="font-semibold">{t('investment.exchange.preview', 'Preview')}</h3>
      {lens && (
        <>
          <p>
            {t(
              'investment.exchange.lensSummary',
              '{{pages}} pages · {{sources}} sources · {{checks}} checks · {{revisions}} revisions',
              {
                pages: lens.pages.length,
                sources: lens.citations.length,
                checks: lens.checks.length,
                revisions: lens.revisions?.length ?? 0
              }
            )}
          </p>
          {lens.rules && (
            <DialogWarning>
              {t('investment.exchange.rulesIncluded', 'This file includes My Rules.')}
            </DialogWarning>
          )}
        </>
      )}
      {world && (
        <p>
          {t(
            'investment.exchange.worldSummary',
            '{{entities}} entities · {{facts}} facts · {{observations}} figures',
            {
              entities: world.entities.length,
              facts: world.facts.length,
              observations: world.observations.length
            }
          )}
        </p>
      )}
      <p
        className="scrollbar-sleek max-h-20 overflow-y-auto text-muted-foreground select-text wrap-anywhere"
        dir="auto"
      >
        {(lens?.pages.map((p) => p.title) ?? world?.entities.map((p) => p.name))?.join(' · ')}
      </p>
      <DialogDisclosure
        label={t('investment.exchange.contents', 'View file contents')}
        variant="code"
      >
        <pre className="select-text whitespace-pre-wrap wrap-anywhere">
          {JSON.stringify(content, null, 2)}
        </pre>
      </DialogDisclosure>
    </div>
  )
}

export function ImportedWorlds({ request }: { request: LensCall }) {
  const t = useTranslate()
  const worlds = useLensRead('world.imports', 0, async () =>
    z
      .array(collection.extend({ sha256: z.string() }))
      .parse(await request({ action: 'world.imports' }))
  )
  if (!worlds?.data?.length) {
    return null
  }
  return (
    <DialogDisclosure label={t('investment.exchange.collections', 'Imported collections')}>
      {worlds.data.map((w) => (
        <div key={w.sha256} className="py-1 wrap-anywhere">
          <p>
            {t(
              'investment.exchange.worldSummary',
              '{{entities}} entities · {{facts}} facts · {{observations}} figures',
              {
                entities: w.entities.length,
                facts: w.facts.length,
                observations: w.observations.length
              }
            )}
          </p>
          <p className="text-muted-foreground" dir="auto">
            {w.entities.map((e) => e.name).join(' · ')}
          </p>
        </div>
      ))}
    </DialogDisclosure>
  )
}
