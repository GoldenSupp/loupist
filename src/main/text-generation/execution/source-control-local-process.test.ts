import { afterEach, expect, it, vi } from 'vitest'
import { createFakeSpawnedChild } from '../../../shared/__fixtures__/fake-spawned-child'
import { proposal } from '../../loupist/processing/contract'
import { stripSingleMarkdownJsonFence } from '../../loupist/processing/orca-agent'
import { finalizeFromAgentOutput } from '../failures/source-control-agent-failure'
import { runLocalSourceControlPlan } from './source-control-local-process'

afterEach(() => {
  vi.restoreAllMocks()
})

// A pipe can cut a UTF-8 character in two; neither half may become U+FFFD in the generated text.
it('keeps a UTF-8 character that arrives split across two stdout chunks', async () => {
  const child = createFakeSpawnedChild()
  const execution = runLocalSourceControlPlan({
    plan: { binary: 'agent', args: [], stdinPayload: null, label: 'agent' },
    cwd: process.cwd(),
    env: {},
    operation: 'commit-message',
    spawnAgent: () => child
  })
  const bytes = Buffer.from('修复终端乱码')
  child.stdout.emit('data', bytes.subarray(0, 2))
  child.stdout.emit('data', bytes.subarray(2))
  child.emit('close', 0)
  expect(await execution.result).toEqual({
    success: true,
    rawOutput: '修复终端乱码',
    agentLabel: 'agent'
  })
  await execution.processClosed
})

it('redacts stdout, stderr, and spawn errors for failed world extraction', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

  const finalized = finalizeFromAgentOutput({
    code: 1,
    signal: null,
    stdout: 'PRIVATE_PASSAGE_MARKER_STDOUT',
    stderr: 'PRIVATE_CREDENTIAL_MARKER_STDERR',
    label: 'Codex',
    operation: 'world-extraction'
  })
  expect(finalized.success).toBe(false)
  if (!finalized.success) {
    expect(finalized.error).not.toContain('PRIVATE_PASSAGE_MARKER_STDOUT')
    expect(finalized.error).not.toContain('PRIVATE_CREDENTIAL_MARKER_STDERR')
  }

  const child = createFakeSpawnedChild()
  child.kill = vi.fn(() => {
    child.emit('exit', null, 'SIGKILL')
    child.emit('close', null, 'SIGKILL')
    return true
  })
  const postSpawn = runLocalSourceControlPlan({
    plan: { binary: 'claude', args: [], stdinPayload: null, label: 'Claude' },
    cwd: process.cwd(),
    env: {},
    operation: 'world-extraction',
    spawnAgent: () => child
  })
  child.emit('error', Object.assign(new Error('PRIVATE_POST_SPAWN_MARKER'), { code: 'EACCES' }))
  const postSpawnResult = await postSpawn.result
  await postSpawn.processClosed
  expect(postSpawnResult.success).toBe(false)
  if (!postSpawnResult.success) {
    expect(postSpawnResult.error).not.toContain('PRIVATE_POST_SPAWN_MARKER')
  }

  const syncSpawn = runLocalSourceControlPlan({
    plan: { binary: 'claude', args: [], stdinPayload: null, label: 'Claude' },
    cwd: process.cwd(),
    env: {},
    operation: 'world-extraction',
    spawnAgent: () => {
      throw Object.assign(new Error('PRIVATE_SPAWN_THROW_MARKER'), { code: 'EPERM' })
    }
  })
  const syncSpawnResult = await syncSpawn.result
  await syncSpawn.processClosed
  expect(syncSpawnResult.success).toBe(false)
  if (!syncSpawnResult.success) {
    expect(syncSpawnResult.error).not.toContain('PRIVATE_SPAWN_THROW_MARKER')
  }

  const logged = JSON.stringify(errorSpy.mock.calls)
  expect(logged).not.toContain('PRIVATE_PASSAGE_MARKER_STDOUT')
  expect(logged).not.toContain('PRIVATE_CREDENTIAL_MARKER_STDERR')
  expect(logged).not.toContain('PRIVATE_POST_SPAWN_MARKER')
  expect(logged).not.toContain('PRIVATE_SPAWN_THROW_MARKER')
  expect(logged).toContain('world-extraction')
})

it('uses strict world extraction parsing and an explicit empty-result branch without leaking stderr', () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  const runId = '62a8b67d-0bdd-4828-a842-9308a0494095'
  const validEnvelope = JSON.stringify({
    type: 'loupist.result',
    version: 1,
    runId,
    result: { from: 'NVIDIA', relation: 'supplies', to: 'OpenAI' }
  })

  const wrappedResult = finalizeFromAgentOutput({
    code: 0,
    stdout: JSON.stringify({ text: validEnvelope }),
    stderr: '',
    label: 'Codex',
    operation: 'world-extraction'
  })
  expect(wrappedResult.success).toBe(true)
  if (wrappedResult.success) {
    expect(wrappedResult.rawOutput).toBe(JSON.stringify({ text: validEnvelope }))
    expect(() => proposal(runId, stripSingleMarkdownJsonFence(wrappedResult.rawOutput))).toThrow()
  }

  const withTokensResult = finalizeFromAgentOutput({
    code: 0,
    stdout: `${validEnvelope}\n[Tokens] 12 in / 4 out`,
    stderr: '',
    label: 'Codex',
    operation: 'world-extraction'
  })
  expect(withTokensResult.success).toBe(true)
  if (withTokensResult.success) {
    expect(withTokensResult.rawOutput).toContain('[Tokens]')
    expect(() =>
      proposal(runId, stripSingleMarkdownJsonFence(withTokensResult.rawOutput))
    ).toThrow()
  }

  const jcodeResult = finalizeFromAgentOutput({
    code: 0,
    stdout: JSON.stringify({ text: validEnvelope }),
    stderr: '',
    label: 'Jcode',
    operation: 'world-extraction',
    outputFormat: 'jcode-json'
  })
  expect(jcodeResult.success).toBe(true)
  if (jcodeResult.success) {
    expect(proposal(runId, stripSingleMarkdownJsonFence(jcodeResult.rawOutput))).toEqual({
      from: 'NVIDIA',
      relation: 'supplies',
      to: 'OpenAI'
    })
  }

  const emptyResult = finalizeFromAgentOutput({
    code: 0,
    stdout: '   \n',
    stderr: 'PRIVATE_EMPTY_STDERR_MARKER',
    label: 'Codex',
    operation: 'world-extraction'
  })
  expect(emptyResult).toMatchObject({
    success: false,
    error: 'Codex returned an empty world extraction result.'
  })
  expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('PRIVATE_EMPTY_STDERR_MARKER')
})
