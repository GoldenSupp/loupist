import { app, dialog, type BrowserWindow } from 'electron'
import { formatAgentTypeLabel } from '../../../shared/agent-status/presentation/agent-type-label'
import type { WorldProcessingRoute, WorldProcessingRequest } from '../../../shared/world-processing'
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
  const ko = app.getLocale().split('-')[0] === 'ko'
  const { source, start, end } = request
  const passage = source.slice(start, end)
  const first = Buffer.byteLength(source.slice(0, start))
  const owner =
    context.scope.kind === 'project'
      ? ko
        ? '프로젝트'
        : 'Project'
      : ko
        ? '독립 봇'
        : 'Standalone bot'
  const agentLabel = formatAgentTypeLabel(route.agent ?? 'pi')
  const modelLabel = route.label || route.model
  const provenanceNote =
    route.isolation === 'read-only-sandbox'
      ? ko
        ? '추출된 사실은 제한 출처로 표시됩니다.'
        : 'Extracted revisions are marked with restricted provenance.'
      : null
  const { response } = await dialog.showMessageBox(window, {
    type: 'question',
    message: ko ? '선택한 구절을 이 모델에 보낼까요?' : 'Send the selected passage to this model?',
    detail: [
      `${owner} ${JSON.stringify(context.projectName ?? context.identity.principal.projectId)}`,
      `${ko ? '프로필' : 'Profile'} ${JSON.stringify(context.profileId)} · ${ko ? '작업 공간' : 'Workspace'} ${JSON.stringify(context.scope.workspace)}`,
      `${agentLabel} · ${modelLabel}${route.effort ? ` · ${route.effort}` : ''} (${route.provider})`,
      ...(provenanceNote ? [provenanceNote] : []),
      `UTF-8 [${first}, ${first + Buffer.byteLength(passage)})`,
      JSON.stringify(passage),
      ko
        ? '선택한 구절만 보내 추출한 관계를 World에 저장합니다. 요금이 부과될 수 있습니다.'
        : 'Send only this passage and save the extracted relationship to World. Charges may apply.'
    ].join('\n'),
    buttons: [ko ? '취소' : 'Cancel', ko ? '한 번 보내기' : 'Send once'],
    defaultId: 0,
    cancelId: 0,
    signal
  })
  context.check()
  signal.throwIfAborted()
  requireThat(!window.isDestroyed(), 'denied')
  return response === 1
}
