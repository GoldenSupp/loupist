import { expect, it } from 'vitest'
import { HOST_COPY } from '../../../../../../shared/host-copy/host-copy'
import type { NativeChatTextBlock } from '../../../../../../shared/native-chat/native-chat-types'
import { nativeChatNoticeBlock } from '../../../../../../shared/native-chat/transcript/notices/native-chat-notice'
import { hostCopyStatusRowText } from '../../../../lib/host-copy/host-copy-text'

// What the host writes for an unmodeled Claude content part: no tone, no presentation.
function fallbackRow(text: string): NativeChatTextBlock {
  return {
    type: 'text',
    text,
    providerFrame: {
      provider: 'claude',
      kind: 'message:assistant:content:new_feature',
      payload: { head: '{"type":"new_feature"}', byteLength: 22, digest: 'd', truncated: false }
    }
  }
}

it('distinguishes host fallback frames from notices and arbitrary provider text', () => {
  const block = fallbackRow(HOST_COPY.claudeUnrenderableContent)
  expect(nativeChatNoticeBlock([block])).toBeUndefined()
  expect(hostCopyStatusRowText(block)).toBe(block.text)
  expect(hostCopyStatusRowText(fallbackRow('Claude used a new tool'))).toBeNull()
})
