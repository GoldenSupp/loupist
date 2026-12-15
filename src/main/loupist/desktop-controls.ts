import { importWorld } from './world/publisher'
import type { desktopReader } from './workspace-access'
import type { StructuredInput } from '../../shared/loupist/import'
import { isOrcaSessionId } from '../../shared/agent-session/identity/orca-session-address'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { dialog } from 'electron'
import type { KnowledgeRequest, PortfolioRequest } from '../../shared/rpc-contract/loupist-params'
import type { Notice } from '../../shared/loupist/bridge'
import { z } from 'zod'
import { getTrustedUIRendererWindow, getTrustedUIRendererWebContents } from '../ipc/ui'
import { requireThat } from './contract'

export const control = lazyZodSchema(() =>
  z.strictObject({
    action: z.enum(['initializeWorld', 'access', 'accept', 'reject']),
    selector: z.string().min(1).max(4096),
    domain: z.enum(['portfolio', 'knowledge']),
    id: z.string().max(128).optional()
  })
)

export function focused() {
  const window = getTrustedUIRendererWindow()
  requireThat(
    window && !window.isDestroyed() && window.isFocused(),
    'trusted_confirmation_required'
  )
  return window
}

export type ControlInput = z.infer<typeof control>

export const chatKnowledgeControl = lazyZodSchema(() => {
  const sessionId = z
    .string()
    .min(1)
    .max(256)
    .refine((value) => isOrcaSessionId(value), 'invalid_session_id')
  return z.discriminatedUnion('action', [
    z.strictObject({
      selector: z.string().min(1).max(4096),
      action: z.literal('get'),
      sessionId: sessionId.optional()
    }),
    z.strictObject({
      selector: z.string().min(1).max(4096),
      action: z.literal('setWorkspaceDefault'),
      enabled: z.boolean(),
      sessionId: sessionId.optional()
    }),
    z.strictObject({
      selector: z.string().min(1).max(4096),
      action: z.literal('setSessionOverride'),
      sessionId,
      enabled: z.boolean().nullable()
    })
  ])
})

export const notify = (notice: Notice) => {
  const sender = getTrustedUIRendererWebContents()
  if (sender && !sender.isDestroyed()) {
    try {
      sender.send('loupist:changed', notice)
    } catch {
      /* The frame detached after commit. */
    }
  }
}

export function needsFocus(req: PortfolioRequest | KnowledgeRequest) {
  if ('verb' in req) {
    return ![
      'list',
      'show',
      'models',
      'status',
      'configure',
      'history',
      'graph',
      'evaluate'
    ].includes(req.verb)
  }
  return !['sources', 'list', 'history', 'summary', 'browse', 'search', 'read', 'cite'].includes(
    req.action
  )
}

export async function confirmTransition(project: string, detail: string) {
  const result = await dialog.showMessageBox(focused(), {
    type: 'warning',
    message: `Restore project history for ${JSON.stringify(project)}?`,
    buttons: ['Cancel', 'Restore history'],
    cancelId: 0,
    defaultId: 0,
    detail: [
      detail,
      'Recheck the saved sources under the current permissions. Eligible sibling workspaces can see the history and drafts. Published records may also be read by authorized CLI and chat sessions.'
    ].join('\n')
  })
  return result.response === 1
}

export function sourceActions(
  editor: ReturnType<typeof desktopReader>,
  desktop: boolean,
  live: () => boolean
) {
  return {
    process: async (input: StructuredInput, review?: string, requestId?: string) => {
      requireThat(live(), 'denied')
      return editor('world', (context) => importWorld(context, { input, review, requestId }))
    },
    pick: desktop
      ? async () => {
          const result = await dialog.showOpenDialog(focused(), {
            properties: ['openDirectory'],
            title: 'Connect a read-only Markdown folder'
          })
          return result.canceled ? undefined : result.filePaths[0]
        }
      : undefined
  }
}
