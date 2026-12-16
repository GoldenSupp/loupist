import { useCallback, useEffect, useEffectEvent, useState } from 'react'
import { z } from 'zod'
import {
  citationSnapshot,
  evolutionEntry,
  lensPage,
  lensRules,
  lensSuggestion
} from '../../../../shared/loupist/lens-page'
import type { LensRequest } from '../../../../shared/loupist/lens-request'
import { lensCheck, snapshot } from '../../../../shared/loupist/lens-wiki'

export type LensCall = (req: LensRequest) => Promise<unknown>

export function useLensCall(workspace: string): LensCall {
  return useCallback(
    async (lens) => {
      const api = window.api?.loupist
      if (!api?.lens) {
        throw new Error('unavailable')
      }
      return api.lens({ selector: `id:${workspace}`, lens })
    },
    [workspace]
  )
}

const summary = z.object({
  id: z.string(),
  kind: z.string(),
  title: z.string(),
  aliases: z.array(z.string()),
  suggested: z.boolean(),
  tags: z.array(z.string()),
  updatedAt: z.string(),
  revision: z.number()
})
const reading = z.object({
  id: z.string(),
  state: z.enum(['ok', 'triggered', 'contested', 'unbound', 'stale']),
  source: z.enum(['live', 'offline', 'none']),
  imported: z.boolean().optional(),
  snapshot: snapshot.optional(),
  alert: z.boolean(),
  fresh: z.boolean()
})
const bound = z.object({
  key: z.string(),
  status: z.enum(['bound', 'ambiguous', 'unbound']),
  localWorldId: z.string().optional(),
  displayLabel: z.string().optional(),
  chartSymbol: z.string().optional()
})
const detailSchema = z.object({
  page: lensPage,
  citations: z.array(citationSnapshot),
  evolution: z.array(evolutionEntry),
  bindings: z.array(bound),
  checks: z.array(lensCheck),
  readings: z.array(reading),
  revisions: z.array(lensPage).default([])
})
export type LensDetail = z.infer<typeof detailSchema>
export type LensRow = z.infer<typeof summary>

export async function pageList(request: LensCall, query: LensRequest) {
  const rows: LensRow[] = []
  for (;;) {
    const batch = z
      .array(summary)
      .parse(await request({ ...query, offset: rows.length, limit: 50 }))
    rows.push(...batch)
    if (batch.length < 50) {
      return rows
    }
  }
}

export async function loadLibrary(request: LensCall) {
  const [pages, status, alerts] = await Promise.all([
    pageList(request, { action: 'list' }),
    request({ action: 'status' }).then((r) =>
      z.object({ legacyUnavailable: z.boolean().optional(), rulesEnabled: z.boolean() }).parse(r)
    ),
    request({ action: 'check.evaluate', input: { alertsOnly: true } })
      .then((r) => z.array(z.string()).parse(r))
      .catch(() => undefined)
  ])
  const attention = new Set([
    ...(alerts ?? []),
    ...pages.filter((p) => p.suggested).map((p) => p.id)
  ])
  pages.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  return { pages, attention, alertsUnavailable: !alerts, ...status }
}

export async function loadPage(request: LensCall, id: string, includeHistory: boolean) {
  if (id === 'rules') {
    return { rules: lensRules.parse(await request({ action: 'rules.get' })) }
  }
  const detail = detailSchema.parse(await request({ action: 'page.show', id, includeHistory }))
  const [backlinks, suggestions] = await Promise.all([
    pageList(request, { action: 'backlinks', id: detail.page.id }),
    request({ action: 'suggestion.list', id: detail.page.id, limit: 1 }).then((r) =>
      z.array(lensSuggestion).parse(r)
    )
  ])
  return { detail, backlinks, suggestions }
}

export function useLensRead<T>(key: string, version: number, load: () => Promise<T>) {
  const [result, set] = useState<{ key: string; data?: T; error?: boolean }>()
  const read = useEffectEvent(load)
  useEffect(() => {
    if (!key) {
      return
    }
    let active = true
    void read().then(
      (data) => {
        if (active) {
          set({ key, data })
        }
      },
      () => {
        if (active) {
          set({ key, error: true })
        }
      }
    )
    return () => {
      active = false
    }
  }, [key, version])
  return key && key === result?.key ? result : undefined
}
