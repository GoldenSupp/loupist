import { useCallback, useEffect, useState, useRef, useEffectEvent } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { applyChartTail, type BoundChart, type ChartResult } from '../../../../shared/chart'
import type { DesktopAssets } from '../../../../shared/desktop-assets'
import type { ChartCommand } from '../../../../shared/rpc-contract/chart-params'
import { isEmptyChartObjectId } from './workspace-object-ref'

export function useChart(
  api: DesktopAssets | undefined,
  workspace: string,
  symbol: string,
  pinned?: string
) {
  const t = useTranslate()
  const [state, setState] = useState<BoundChart>()
  const [error, setError] = useState('')
  const [program, setProgram] = useState<Pick<BoundChart, 'programId' | 'programStatus'>>()
  const [deleted, setDeleted] = useState(false)

  const generation = useRef(0)
  const selector = `id:${workspace}`
  const current = useRef<BoundChart | undefined>(undefined)
  const accept = useCallback((next: BoundChart) => {
    const prev = current.current
    if (prev && (prev.scopeKey !== next.scopeKey || prev.cursor > next.cursor)) {
      return
    }
    if (prev && (prev.templateVersion ?? 0) > (next.templateVersion ?? 0)) {
      next = { ...next, templates: prev.templates, templateVersion: prev.templateVersion }
    }
    current.current = next
    setState(next)
  }, [])
  const readFailed = useEffectEvent(() =>
    setError(
      pinned
        ? t(
            'investment.chart.snapshotUnavailable',
            'This chart citation is unavailable. Open the latest chart instead.'
          )
        : t(
            'investment.chart.readFailed',
            'Could not open this chart. Check the workspace and chart name.'
          )
    )
  )
  useEffect(() => {
    function invalidate() {
      generation.current++
    }
    invalidate()
    current.current = undefined
    setState(undefined)
    setProgram(undefined)
    setDeleted(false)
    setError('')
    if (!api || isEmptyChartObjectId(symbol)) {
      return
    }
    let live = true
    let observed = -1
    let pending = false
    let recheckOwner = false
    let templates = 0
    async function refresh() {
      if (pending) {
        return
      }
      const request = generation.current
      pending = true
      recheckOwner = false
      try {
        const result = await api?.chart({
          selector,
          objectId: symbol,
          command: { action: 'read-selection', revision: pinned }
        })
        pending = false
        if (live && request !== generation.current) {
          void refresh()
          return
        }
        if (!live || !result?.state) {
          return
        }
        if (current.current && current.current.scopeKey !== result.scopeKey) {
          invalidate()
          current.current = undefined
          observed = -1
          templates = 0
        }
        const latest = result.current ?? result.state
        setDeleted(!!result.deleted)
        setProgram({ programId: latest.programId, programStatus: latest.programStatus })
        accept({ ...latest, selection: result.state.selection, scopeKey: result.scopeKey })
        if (
          recheckOwner ||
          latest.cursor < observed ||
          templates > (current.current?.templateVersion ?? 0)
        ) {
          void refresh()
        }
      } catch {
        pending = false
        if (live) {
          readFailed()
        }
      }
    }
    const off = pinned
      ? undefined
      : window.api?.loupist?.subscribe((notice) => {
          if (notice.workspace === workspace && notice.domain === 'programs') {
            recheckOwner = true
            void refresh()
          }
        })
    const stop = api.onChartChanged((n) => {
      if (pinned || n.workspace !== workspace) {
        return
      }
      const prev = current.current
      if (!prev || prev.scopeKey !== n.scopeKey) {
        recheckOwner = true
        void refresh()
        return
      }
      if (n.objectRef.id === symbol && n.deleted && n.cursor > prev.cursor) {
        invalidate()
        setDeleted(true)
        setError('')
        current.current = undefined
        setState(undefined)
        observed = n.cursor
        void refresh()
        return
      }
      if (n.templateVersion !== undefined) {
        if (n.templateVersion > Math.max(templates, prev.templateVersion ?? 0)) {
          templates = n.templateVersion
          void api
            .chart({
              selector,
              objectId: symbol,
              expectedScope: prev.scopeKey,
              command: { action: 'template-list' }
            })
            .then((result) => {
              if (live && current.current?.scopeKey === result.scopeKey && result.templates) {
                accept({
                  ...current.current,
                  templates: result.templates,
                  templateVersion: result.templateVersion
                })
              }
            })
            .catch(() => {
              if (live) {
                void refresh()
              }
            })
        }
        return
      }
      if (n.objectRef.id !== symbol || n.cursor <= observed || n.cursor <= prev.cursor) {
        return
      }
      observed = n.cursor
      const next = applyChartTail(prev, n)
      if (next) {
        accept(next)
      } else {
        void refresh()
      }
    })
    void refresh()
    return () => {
      invalidate()
      live = false
      stop()
      off?.()
    }
  }, [api, selector, symbol, pinned, workspace, accept])
  const failure = (command: ChartCommand, e: unknown) => {
    const message = e instanceof Error ? e.message : ''
    const diagnostic = /Invalid study: [A-Z_]+ at (\d+):(\d+) · ([^\n]+)/.exec(message)
    if (diagnostic) {
      const [, line, col, reason] = diagnostic
      return `${t('investment.script.drawer.where', 'Line {{line}}:{{col}}', { line, col })} · ${reason}`
    }
    if (message.includes('Script changed') || message.includes('Unknown script')) {
      return t(
        'investment.script.changed',
        'This script changed or was deleted. Check My Scripts for the latest version or save a copy under a new name.'
      )
    }
    if (message.includes('Script limit reached')) {
      return t('investment.script.libraryLimit', 'Delete a saved script before adding another.')
    }
    if (message.includes('Script chart limit reached')) {
      return t(
        'investment.script.chartLimit',
        'A chart can have up to 8 scripts and 48 script outputs.'
      )
    }
    if (message.includes('Drawing limit reached')) {
      return t('investment.chart.limit', 'Drawing limit reached. Remove a drawing and try again.')
    }
    if (message.includes('Select a shorter range')) {
      return t('investment.chart.shorter', 'Too many indicator values. Select a shorter range.')
    }
    if (command.action === 'select') {
      return t('investment.chart.selectAgain', 'The chart changed. Select the bars again.')
    }
    if (message.includes('Chart layout changed') || message.includes('Templates changed')) {
      return t(
        'investment.chart.staleLayout',
        'The chart changed. Reopen the settings and review your changes.'
      )
    }
    if (message.includes('Template already exists')) {
      return t(
        'investment.chart.duplicateTemplate',
        'That name is taken. Choose another template name.'
      )
    }
    if (message.includes('Template limit reached')) {
      return t('investment.chart.templateLimit', 'Delete a template before saving another.')
    }
    if (message.includes('Study limit reached')) {
      return t('investment.chart.studyLimit', 'Remove an indicator before adding another.')
    }
    return t('investment.chart.updateFailed', 'Could not update this chart. Try again.')
  }

  const run = (
    command: ChartCommand,
    onSuccess?: (result: ChartResult) => void,
    onFailure?: (message: string) => void
  ) => {
    if (!api || pinned || deleted || isEmptyChartObjectId(symbol)) {
      return
    }
    setError('')
    const id = generation.current
    void api
      .chart({ selector, objectId: symbol, expectedScope: state?.scopeKey, command })
      .then((result) => {
        if (id === generation.current) {
          if (result.state) {
            accept({ ...result.state, scopeKey: result.scopeKey })
          }
          onSuccess?.(result)
        }
      })
      .catch((e: unknown) => {
        if (id === generation.current) {
          const message = failure(command, e)
          if (onFailure) {
            onFailure(message)
          } else {
            setError(message)
          }
        }
      })
  }

  return { state, program, deleted, error, setError, selector, run }
}
