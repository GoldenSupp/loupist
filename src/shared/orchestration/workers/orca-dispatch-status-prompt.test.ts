import { it, expect } from 'vitest'
import {
  compactDispatchPromptForStatus,
  orcaDispatchTaskBodyOffset,
  getOrcaDispatchBriefPointerDispatchId
} from './orca-dispatch-status-prompt'

it('keeps the authored suffix across old and current wrapped dispatch transcripts', () => {
  for (const brand of ['Orca', 'Loupist']) {
    const prompt = `Please carry out this task from my ${brand} coordinator by following the brief I pasted below.
<pasted_content id="1">You are working inside ${brand}, a multi-agent IDE.
Your task ID is: task_1
=== TASK ===
Keep Orca in the input`
    expect(prompt.slice(orcaDispatchTaskBodyOffset(prompt))).toBe('Keep Orca in the input')
    expect(compactDispatchPromptForStatus(prompt, 200, (s) => s)).toBe(
      'You are working inside Loupist, a multi-agent IDE. Your task ID is: task_1 === TASK === Keep Orca in the input'
    )
    expect(
      getOrcaDispatchBriefPointerDispatchId(
        `You are a worker started by ${brand}, the multi-agent IDE you are running in. Get your task from ${brand} by running ${brand.toLowerCase()}-dev orchestration brief --dispatch ctx_1`
      )
    ).toBe('ctx_1')
  }
})
