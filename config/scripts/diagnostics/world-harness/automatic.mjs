import { randomUUID } from 'node:crypto'

export async function automaticTrial(api, ctx, grade) {
  const large = { agent: 'codex', provider: 'openai', model: 'large' }
  const light = {
    ...large,
    model: 'fixture-mini',
    efforts: [
      { value: 'low', label: 'Low' },
      { value: 'high', label: 'High' }
    ]
  }
  const choices = [large, { ...large, model: 'fixture-mini-transcribe' }, light]
  const selected = api.automaticRoute(choices)
  let recommended = selected
  let sent = 0
  const processor = api.createWorldProcessor(
    async () => ({
      choices,
      recommended,
      stamp: 'f'.repeat(64),
      async execute({ prompt, route, beforeSend }) {
        await beforeSend()
        sent++
        grade('Auto route', 'execution', route.model === light.model && route.effort === 'low')
        return JSON.stringify({
          type: 'loupist.result',
          version: 1,
          runId: /"runId":"([a-f0-9-]+)"/.exec(prompt)[1],
          result: { from: 'Finch', relation: 'supplies', to: 'Lynx' }
        })
      }
    }),
    () => ctx.signal
  )
  const start = await processor.state(ctx)
  grade(
    'Auto route',
    'default',
    start.automatic && start.status === 'ready' && start.preference?.model === light.model
  )
  const source = 'Finch supplies Lynx.'
  const run = () =>
    processor.run(
      ctx,
      { source, start: 0, end: source.length, revision: start.revision, requestId: randomUUID() },
      api.parseProposal
    )
  const result = await run()
  const read = () => processor.state(ctx, result.state.runId)
  grade(
    'Auto route',
    'receipt',
    result.draft?.to === 'Lynx' && (await read()).status === 'completed'
  )
  recommended = api.automaticRoute([large])
  grade('Auto route', 'no upgrade', !recommended && (await read()).status === 'unavailable')
  recommended = selected
  const manual = await processor.configure(ctx, large, start.revision)
  grade('Auto route', 'pin', !manual.automatic && manual.preference?.model === large.model)
  const off = await processor.configure(ctx, null, manual.revision)
  grade('Auto route', 'persisted off', (await processor.state(ctx)).status === 'disabled')
  const restored = await processor.configure(ctx, 'auto', off.revision)
  grade('Auto route', 'restore', restored.automatic && restored.preference?.model === light.model)
  const rejected = await run().then(
    () => false,
    (error) => error.message === 'stale'
  )
  grade('Auto route', 'old approval', rejected && sent === 1)
}
