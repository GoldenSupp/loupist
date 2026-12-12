import { randomUUID } from 'node:crypto'
import { app, dialog, type BrowserWindow } from 'electron'
import { macLocalBuild } from '../startup/mac-local-build'
import { key, requireThat } from './contract'
import { previewLifetime, type Approval, type PreviewRun } from './event-receipts'
import type { SavedObservation } from './portfolio/saved-channel'
import { previewTargets } from './preview-targets'
import { profileReceipts } from './receipt-client'

type Target = PreviewRun['target']
const modes = ['program', 'agent', 'both'] as const

async function offer(window: BrowserWindow, observation: SavedObservation) {
  const { signal, current, verifyHead } = observation
  const observedAt = Date.now()
  function check() {
    const age = Date.now() - observedAt
    requireThat(!signal.aborted && age >= 0 && age <= previewLifetime && current(), 'denied')
  }
  check()
  const ko = app.getLocale().startsWith('ko')
  const choice = await dialog.showMessageBox(window, {
    type: 'question',
    message: ko ? '저장한 보유 내역으로 한 번만 미리 볼까요?' : 'Preview this saved change once?',
    detail: ko
      ? '보유 항목이 하나 이상이면 선택한 모의 대상에 항목 수와 버전만 전달하고 로컬 기록을 남깁니다. 프로그램이나 AI를 실행하지 않습니다.'
      : 'If any holdings remain, preview their count and revision with the selected simulators and keep a local receipt. No program or AI will run.',
    buttons: ko
      ? ['취소', '프로그램', '에이전트', '둘 다']
      : ['Cancel', 'Program', 'Agent', 'Both'],
    checkboxLabel: ko ? '이번 변경에만 허용' : 'Allow only for this change',
    checkboxChecked: false,
    defaultId: 0,
    cancelId: 0,
    signal
  })
  const mode = modes[choice.response - 1]
  if (!choice.checkboxChecked || !mode) {
    return
  }
  check()
  const { directory, view, revision, previousRevision, scope } = observation
  const { head, scope: route } = view
  requireThat(
    view.status === 'ready' &&
      route.host === 'local' &&
      route.origin === 'conversation' &&
      route.mode === 'live' &&
      route.sourceId === 'saved-manual' &&
      route.routeId === 'desktop' &&
      route.accountId === null &&
      head?.revision === revision &&
      head.object.sourceId === route.sourceId &&
      head.object.revision === String(revision) &&
      previousRevision + 1 === revision &&
      view.positions.length > 0,
    'denied'
  )
  const approval: Approval = {
    scope,
    revision,
    kind: route.kind,
    lease: key('saved-preview-lease', route, randomUUID()),
    observedAt,
    positions: view.positions.length,
    mode
  }
  const selected: Target[] = mode === 'both' ? ['program', 'agent'] : [mode]
  function checkTarget(target: Target) {
    check()
    const adapter = previewTargets[target]
    requireThat(
      selected.includes(target) && adapter?.device === 'local' && adapter.available(),
      'denied'
    )
    return adapter
  }
  async function fresh() {
    check()
    requireThat(await verifyHead(), 'stale')
    check()
  }
  const owner = profileReceipts(directory)
  const results: string[] = []
  try {
    await fresh()
    const reservation = await owner.event({ ...approval, step: { action: 'reserve' } }, () =>
      selected.forEach(checkTarget)
    )
    requireThat(reservation.action === 'reserved' && reservation.lease === approval.lease, 'denied')
    const remaining = new Set(selected)
    for (const run of reservation.runs) {
      const { target, requestId, runId } = run
      requireThat(remaining.delete(target), 'denied')
      await fresh()
      const reply = await checkTarget(target).preview({
        ...run,
        positions: approval.positions,
        revision
      })
      checkTarget(target)
      requireThat(
        reply.state === 'settled' &&
          reply.target === target &&
          reply.requestId === requestId &&
          reply.runId === runId,
        'unverified'
      )
      const receipt = await owner.event(
        { ...approval, step: { action: 'settle', target, requestId, runId } },
        () => checkTarget(target)
      )
      checkTarget(target)
      requireThat(
        receipt.action === 'settled' && receipt.runId === runId && receipt.requestId === requestId,
        'unverified'
      )
      const name = target === 'program' ? (ko ? '프로그램' : 'Program') : ko ? '에이전트' : 'Agent'
      results.push(`${name} · ${reply.result}`)
    }
  } catch {
    // A lost reply may have committed. Do not retry or release uncertain results.
    results.length = 0
  }
  await fresh()
  selected.forEach(checkTarget)
  await dialog.showMessageBox(window, {
    type: 'info',
    message: ko ? '보유 항목 수 미리 보기' : 'Holding count preview',
    detail:
      results.length === selected.length
        ? results.join('\n')
        : ko
          ? '모든 결과를 확인하지 못했습니다. 자동으로 재시도하지 않습니다.'
          : 'Some results could not be confirmed. There will be no automatic retry.',
    signal
  })
}

export function createSavedPreview(window: BrowserWindow) {
  return (observation: SavedObservation) => {
    if (macLocalBuild && process.platform === 'darwin') {
      return offer(window, observation).catch(() => {})
    }
    return undefined
  }
}
