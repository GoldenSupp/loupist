import { dialog, type BrowserWindow } from 'electron'
import { formatAgentTypeLabel } from '../../../shared/agent-status/presentation/agent-type-label'
import type { WorldProcessingRoute, WorldProcessingRequest } from '../../../shared/world-processing'
import { translateMain } from '../../i18n/main-i18n'
import { requireThat } from '../contract'
import type { WorldContext } from '../desktop-knowledge-graph'

export async function confirmExtraction(
  window: BrowserWindow,
  context: WorldContext,
  route: WorldProcessingRoute,
  request: WorldProcessingRequest,
  signal: AbortSignal
) {
  context.check()
  signal.throwIfAborted()
  requireThat(
    !window.isDestroyed() && window.isFocused() && context.scope.view === 'world',
    'denied'
  )
  const { source, start, end } = request
  const passage = source.slice(start, end)
  const first = Buffer.byteLength(source.slice(0, start))
  const owner =
    context.scope.kind === 'project'
      ? translateMain('investment.extraction.project', 'Project')
      : translateMain('investment.extraction.bot', 'Standalone bot')
  const profile = translateMain('investment.extraction.profile', 'Profile')
  const workspace = translateMain('investment.extraction.workspace', 'Workspace')
  const agentLabel = formatAgentTypeLabel(route.agent ?? 'pi')
  const modelLabel = route.label || route.model
  const provenanceNote =
    route.isolation === 'read-only-sandbox'
      ? translateMain(
          'investment.extraction.restricted',
          'The extracted facts will have restricted sources.'
        )
      : null
  const { response } = await dialog.showMessageBox(window, {
    type: 'question',
    message: translateMain(
      'investment.extraction.question',
      'Send the selected passage to this model?'
    ),
    detail: [
      `${owner} ${JSON.stringify(context.projectName ?? context.identity.principal.projectId)}`,
      `${profile} ${JSON.stringify(context.profileId)} · ${workspace} ${JSON.stringify(context.scope.workspace)}`,
      `${agentLabel} · ${modelLabel}${route.effort ? ` · ${route.effort}` : ''} (${route.provider})`,
      ...(provenanceNote ? [provenanceNote] : []),
      `UTF-8 [${first}, ${first + Buffer.byteLength(passage)})`,
      JSON.stringify(passage),
      translateMain(
        'investment.extraction.effect',
        'Only this passage will be sent. The extracted relationship will be saved in World. Charges may apply.'
      )
    ].join('\n'),
    buttons: [
      translateMain('common.cancel', 'Cancel'),
      translateMain('investment.extraction.send', 'Send once')
    ],
    defaultId: 0,
    cancelId: 0,
    signal
  })
  context.check()
  signal.throwIfAborted()
  requireThat(!window.isDestroyed(), 'denied')
  return response === 1
}
