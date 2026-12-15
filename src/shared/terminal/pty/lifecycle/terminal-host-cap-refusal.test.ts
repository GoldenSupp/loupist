import { describe, expect, it } from 'vitest'
import {
  readTerminalHostCapRefusal,
  TerminalHostCapError,
  terminalUsageNotice
} from './terminal-host-cap-refusal'

describe('terminal host cap', () => {
  it('reads the counts back from any wrapping of the refusal message', () => {
    const wrapped = `Failed to create the startup terminal for /repo/wt: ${new TerminalHostCapError(250, 256).message}`

    expect(readTerminalHostCapRefusal(new Error(wrapped))).toEqual({
      code: 'terminal_host_cap',
      inUse: 250,
      limit: 256
    })
  })

  it('names terminal usage from 90% of the cap, and not below it', () => {
    expect(terminalUsageNotice({ terminalsInUse: 231, maxTerminals: 256 })).toBeDefined()
    expect(terminalUsageNotice({ terminalsInUse: 9, maxTerminals: 10 })).toBeDefined()
    expect(terminalUsageNotice({ terminalsInUse: 230, maxTerminals: 256 })).toBeUndefined()
    expect(terminalUsageNotice(null)).toBeUndefined()
    expect(terminalUsageNotice({ terminalsInUse: 3, maxTerminals: 0 })).toBeUndefined()
  })
})
