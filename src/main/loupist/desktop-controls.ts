import { translateMain } from '../i18n/main-i18n'
import type { HistorySummary } from './world/publisher'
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
  return !['list', 'history', 'summary'].includes(req.action)
}

export async function confirmTransition(project: string, detail: HistorySummary[]) {
  const result = await dialog.showMessageBox(focused(), {
    type: 'warning',
    message: translateMain(
      'investment.data.restoreHistoryTitle',
      'Restore project history for {{project}}?',
      {
        project: JSON.stringify(project)
      }
    ),
    buttons: [
      translateMain('common.cancel', 'Cancel'),
      translateMain('investment.data.restoreHistoryAction', 'Restore history')
    ],
    cancelId: 0,
    defaultId: 0,
    detail: [
      ...detail.map(({ view, seq, configRevision, scopeEpoch }) =>
        translateMain(
          'investment.data.restoreHistorySummary',
          '{{view}} · Changes saved {{seq}} · Settings version {{settings}} · Access version {{access}}',
          {
            view: view === 'world' ? 'World' : 'Lens',
            seq,
            settings: configRevision,
            access: scopeEpoch
          }
        )
      ),
      translateMain(
        'investment.data.restoreHistoryDetail',
        'Loupist will recheck saved sources under current permissions. Other eligible workspaces in this project can see the history and drafts. Authorized CLI and chat sessions can also read published records.'
      )
    ].join('\n')
  })
  return result.response === 1
}
