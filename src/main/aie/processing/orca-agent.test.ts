import { describe, expect, it } from 'vitest'
import { proposal } from './contract'
import {
  isolationForWorldAgent,
  providerForWorldAgent,
  stripSingleMarkdownJsonFence
} from './orca-agent'

describe('orca-agent world processing', () => {
  it('classifies tool-free vs read-only-sandbox agents explicitly', () => {
    for (const agent of ['pi', 'claude', 'antigravity', 'gemini']) {
      expect(isolationForWorldAgent(agent)).toBe('tool-free')
    }
    for (const agent of [
      'codex',
      'cursor',
      'grok',
      'opencode',
      'opencode2',
      'copilot',
      'kimi',
      'dsh',
      'jcode',
      'omp'
    ]) {
      expect(isolationForWorldAgent(agent)).toBe('read-only-sandbox')
    }
  })

  it('resolves provider provenance across direct agents and compound model ids', () => {
    expect(providerForWorldAgent('claude')).toBe('anthropic')
    expect(providerForWorldAgent('codex')).toBe('openai')
    expect(providerForWorldAgent('gemini')).toBe('google')
    expect(providerForWorldAgent('grok')).toBe('xai')
    expect(providerForWorldAgent('opencode', 'opencode/gpt-5.4-mini')).toBe('opencode')
    expect(providerForWorldAgent('pi', 'openai/gpt-5')).toBe('openai')
  })

  it('unwraps a single outer json fence while keeping prose-wrapped output strict-rejected', () => {
    const runId = '62a8b67d-0bdd-4828-a842-9308a0494095'
    const raw = JSON.stringify({
      type: 'aie.result',
      version: 1,
      runId,
      result: { from: 'NVIDIA', relation: 'sources_hbm_from', to: 'SK Hynix' }
    })

    const fenced = `\`\`\`json\n${raw}\n\`\`\``
    expect(proposal(runId, stripSingleMarkdownJsonFence(fenced))).toEqual({
      from: 'NVIDIA',
      relation: 'sources_hbm_from',
      to: 'SK Hynix'
    })
    expect(proposal(runId, stripSingleMarkdownJsonFence(raw))).toEqual({
      from: 'NVIDIA',
      relation: 'sources_hbm_from',
      to: 'SK Hynix'
    })

    const proseWrapped = `Here is the JSON result:\n${fenced}`
    expect(() => proposal(runId, stripSingleMarkdownJsonFence(proseWrapped))).toThrow()
  })
})
