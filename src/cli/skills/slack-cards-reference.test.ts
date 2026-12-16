import { expect, it } from 'vitest'
import { validateSlackCard } from '../../shared/connector-slack-card'
import { loadCanonicalGuides, requireTopic } from './bundled-skill-guide-table'

it('keeps the Slack card example valid through the installed guide alias', async () => {
  const guide = requireTopic(new Map([['topic', 'orca-cli']]), await loadCanonicalGuides())
  const markdown = guide.references.find((reference) => reference.name === 'slack-cards')?.markdown
  const example = markdown?.match(/^```json\n([\s\S]+?)\n```$/m)
  expect(example?.[1]).toBeDefined()
  expect(validateSlackCard(JSON.parse(example![1]!))).toMatchObject({ ok: true })
})
