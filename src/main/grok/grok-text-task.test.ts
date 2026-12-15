import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  completeFakeSpawn,
  createFakeSpawnedChild
} from '../../shared/__fixtures__/fake-spawned-child'
import { runGrokTextTask } from './grok-text-task'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('runGrokTextTask world extraction operation', () => {
  it('propagates world-extraction redaction so failed output never prints private markers', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const spawnAgent = () => {
      const child = createFakeSpawnedChild()
      queueMicrotask(() =>
        completeFakeSpawn(child, {
          stdout: 'PRIVATE_GROK_STDOUT_MARKER',
          stderr: 'PRIVATE_GROK_STDERR_MARKER',
          code: 1
        })
      )
      return child
    }

    await expect(
      runGrokTextTask({
        launch: { command: '/usr/local/bin/grok', args: [], prefixArgs: [] },
        cwd: process.cwd(),
        prompt: 'Extract one fact.',
        sessionId: '62a8b67d-0bdd-4828-a842-9308a0494095',
        signal: new AbortController().signal,
        timeoutMs: 5000,
        operation: 'world-extraction',
        spawnAgent
      })
    ).rejects.toThrow('Grok did not complete world extraction')

    const logged = JSON.stringify(errorSpy.mock.calls)
    expect(logged).not.toContain('PRIVATE_GROK_STDOUT_MARKER')
    expect(logged).not.toContain('PRIVATE_GROK_STDERR_MARKER')
    expect(logged).toContain('world-extraction')
  })

  it('returns valid world-extraction JSON envelopes without stripping strict structure', async () => {
    const validEnvelope = JSON.stringify({
      type: 'loupist.result',
      version: 1,
      runId: '62a8b67d-0bdd-4828-a842-9308a0494095',
      result: { from: 'AMD', relation: 'competes_with', to: 'NVIDIA' }
    })
    const spawnAgent = () => {
      const child = createFakeSpawnedChild()
      queueMicrotask(() => completeFakeSpawn(child, { stdout: validEnvelope, stderr: '', code: 0 }))
      return child
    }

    const raw = await runGrokTextTask({
      launch: { command: '/usr/local/bin/grok', args: [], prefixArgs: [] },
      cwd: process.cwd(),
      prompt: 'Extract one fact.',
      sessionId: '62a8b67d-0bdd-4828-a842-9308a0494095',
      signal: new AbortController().signal,
      timeoutMs: 5000,
      operation: 'world-extraction',
      spawnAgent
    })

    expect(raw).toBe(validEnvelope)
  })
})
