import { describe, expect, it } from 'vitest'
import { proposal } from './contract'

describe('World extraction envelope', () => {
  it('rejects an ambiguous proposal even when JSON parsing leaves a valid triple', () => {
    const run = '62a8b67d-0bdd-4828-a842-9308a0494095'
    const prefix = `{"type":"aie.result","version":1,"runId":"${run}","result":{`
    const fields = '"from":"A: \\"West\\"","relation":"supplies","to":"B"}}'
    expect(proposal(run, prefix + fields)).toEqual({
      from: 'A: "West"',
      relation: 'supplies',
      to: 'B'
    })
    expect(() => proposal(run, `${prefix}"\\u0066rom":"different",${fields}`)).toThrow()
    expect(() => proposal('other', prefix + fields)).toThrow()
  })
})
