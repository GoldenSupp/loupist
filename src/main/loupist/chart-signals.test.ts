import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { canWakeFromSignal } from '../../shared/automations/workspace-signal'
import { ChartParams, type ChartCommand } from '../../shared/rpc-contract/chart-params'
import { ChartStore } from './chart-store'

it('commits one wake per new signal edge across retries, rollback, restart and replay', () => {
  const root = mkdtempSync(join(tmpdir(), 'chart-signals-'))
  const db = join(root, 'charts.sqlite')
  let store = new ChartStore(db)
  const run = (command: ChartCommand, actor: 'user' | 'agent' = 'agent', check?: () => void) =>
    store.run(
      'workspace',
      ChartParams.parse({ selector: 'id:workspace', objectId: 'one', command }),
      actor,
      check
    )
  const tick = (seq: number, price: number) =>
    ({
      action: 'stream',
      seq,
      streamId: 'test',
      frames: [{ type: 'tick', atMs: seq * 60_000, price }]
    }) satisfies ChartCommand
  const automationId = '4bc51e46-3614-452a-9623-b501caae1c47'
  const source = 'study("Threshold")\nplot(close)\nsignal(close > 1, "High", key="high")'
  const load = {
    action: 'load',
    mode: 'batch',
    tf: '1m',
    source: 'test',
    bars: [
      { timestamp: 0, close: 1 },
      { timestamp: 60_000, close: 2 }
    ]
  } satisfies ChartCommand
  try {
    run({ ...load, mode: 'live', bars: load.bars.slice(0, 1) })
    const script = run({
      action: 'script-attach',
      slug: 'threshold',
      source,
      layoutRevision: 1
    }).script!
    const id = script.study!.id
    const link = {
      action: 'study-update',
      layoutRevision: 2,
      id,
      patch: {},
      signal: { key: 'high', automationId }
    } satisfies ChartCommand
    expect(() => run(link)).toThrow('denied')
    run(link, 'user')
    expect(run(tick(1, 2)).signals).toBeUndefined()
    expect(() =>
      run(tick(2, 3), 'agent', () => {
        throw new Error('rollback')
      })
    ).toThrow('rollback')
    expect(run(tick(2, 3)).signals).toEqual([automationId])
    expect(run(tick(2, 3)).signals).toBeUndefined()
    expect(run(tick(3, 1)).signals).toBeUndefined()
    store.close()
    store = new ChartStore(db)
    expect(run(load).signals).toBeUndefined()
    const bars = [
      { timestamp: 180000, close: 1 },
      { timestamp: 240000, close: 3 }
    ]
    expect(run({ ...load, bars }).signals).toEqual([automationId])
    expect(run({ ...load, bars }).signals).toBeUndefined()
    expect(run({ ...load, bars: [{ timestamp: 300000, close: 4 }] }).signals).toBeUndefined()
    const revised = run(
      {
        action: 'script-revise',
        id,
        slug: 'threshold',
        source: source.replace('> 1', '> 2'),
        expectedHash: script.versionHash!,
        layoutRevision: 7
      },
      'user'
    )
    expect(revised.state?.signalLinks).toEqual([])
  } finally {
    store.close()
    rmSync(root, { recursive: true, force: true })
  }
})

it('drops feedback while the agent is busy or a recent signal run is cooling down', () => {
  expect(
    canWakeFromSignal([{ trigger: 'scheduled', status: 'dispatched', createdAt: 0 }], 600000)
  ).toBe(false)
  const finished = [{ trigger: 'event', status: 'completed', createdAt: 10000 }] as const
  expect(canWakeFromSignal(finished, 309999)).toBe(false)
  expect(canWakeFromSignal(finished, 310000)).toBe(true)
})
