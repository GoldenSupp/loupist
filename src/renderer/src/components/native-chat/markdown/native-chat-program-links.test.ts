import { expect, it } from 'vitest'
import { linkedProgramIds } from './native-chat-program-links'

it('only offers a program once for an actionable link in assistant prose', () => {
  expect(
    linkedProgramIds(
      [
        '[Review][draft] and [again][draft] or [other](loupist:programs/42700445-caeb-40a9-b22e-f2b3b71750c0)',
        '',
        '> [draft]: loupist:programs/5de9cdec-c5d3-43ff-bc09-b84fdaee9359',
        '',
        '[draft]: loupist:programs/43a71d20-6bab-458c-b51d-02f45ff5f11b',
        '',
        '> [Quoted](loupist:programs/43a71d20-6bab-458c-b51d-02f45ff5f11b)',
        '',
        '`[Example](loupist:programs/43a71d20-6bab-458c-b51d-02f45ff5f11b)`',
        '',
        '[Invalid](loupist:programs/43a71d20-6bab-458c-b51d-02f45ff5f11b/start)'
      ].join('\n')
    )
  ).toEqual(['5de9cdec-c5d3-43ff-bc09-b84fdaee9359', '42700445-caeb-40a9-b22e-f2b3b71750c0'])
})
