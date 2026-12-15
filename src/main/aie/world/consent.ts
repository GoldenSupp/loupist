import { app, dialog, type BrowserWindow } from 'electron'
import { formatAgentTypeLabel } from '../../../shared/agent-status/presentation/agent-type-label'
import type { WorldEdit, WorldRevision } from '../../../shared/world-editor'
import type { WorldProcessingRoute, WorldProcessingRequest } from '../../../shared/world-processing'
import { describeProposal, type Trace } from './proposal'
import { requireThat } from '../contract'
import type { WorldContext } from '../desktop-knowledge-graph'

export async function confirmWorld(
  window: BrowserWindow,
  context: WorldContext,
  edit: WorldEdit,
  revisions: WorldRevision[],
  trace?: Trace
) {
  context.check()
  requireThat(!window.isDestroyed() && window.isFocused(), 'denied')
  const { profileId, identity, scope, signal } = context
  const fact =
    edit.op === 'save' ? edit : revisions.find((row) => row.revisionId === edit.revisionId)
  requireThat(fact, 'stale')
  const ko = app.getLocale().split('-')[0] === 'ko'
  requireThat((scope.view === 'lens') === !!fact.lens, 'denied')
  const destination = scope.view === 'lens' ? 'Lens' : 'World'
  const action =
    edit.op === 'remove'
      ? ko
        ? `${destination}에서 제외`
        : `Remove from ${destination}`
      : edit.available
        ? ko
          ? `저장하고 ${destination}에 포함`
          : `Save and include in ${destination}`
        : ko
          ? '초안 저장'
          : 'Save draft'
  const owner =
    scope.kind === 'project' ? (ko ? '프로젝트' : 'Project') : ko ? '독립 봇' : 'Standalone bot'
  const revision = edit.op === 'remove' ? edit.revisionId : edit.previousRevisionId
  const quote = JSON.stringify(fact.source.slice(fact.start, fact.end))
  const perspective = fact.lens
  const dependencies =
    perspective?.requires.map((id) => {
      const row = revisions.find((r) => r.revisionId === id)
      requireThat(row?.lens, 'stale')
      return [
        ko ? '필수 근거' : 'Requires',
        JSON.stringify(row.title),
        JSON.stringify(row.lens.measurement),
        id,
        JSON.stringify(row.source.slice(row.start, row.end)),
        JSON.stringify(row.lens.unit)
      ].join(' · ')
    }) ?? []
  const conditions = perspective
    ? [
        ko
          ? 'Lens · 사용자가 입력한 원문과 제목입니다. 제공자가 검증한 자료가 아닙니다.'
          : 'Lens · You entered the text and title. No provider verification.',
        (ko ? '직접 입력한 측정 항목 ' : 'Your measurement ') +
          JSON.stringify(perspective.measurement),
        (ko ? '직접 지정한 단위 ' : 'Your declared unit ') + JSON.stringify(perspective.unit),
        ...(edit.op === 'save'
          ? [
              ko
                ? '수치 뒤의 단위 표기만 대조했습니다. 의미나 환산은 검증하지 않습니다.'
                : 'Only the unit text following the number was matched. Its meaning and scale are unverified.'
            ]
          : []),
        (ko ? '지지 조건 ' : 'Support ') + perspective.support,
        ...(perspective.counter
          ? [(ko ? '반증 우선 ' : 'Counter takes precedence ') + perspective.counter]
          : []),
        (ko ? '표시 조건 ' : 'Show only when ') +
          (ko
            ? { supported: '지지됨', contradicted: '반증됨', unmet: '미충족' }[perspective.when]
            : perspective.when),
        ...dependencies,
        ...(dependencies.length
          ? [
              ko
                ? '선택한 버전과 그 상위 근거를 함께 인용합니다.'
                : 'Cite the selected revisions and all their supporting sources.'
            ]
          : [])
      ]
    : []
  const proposal = trace && edit.op === 'save' ? describeProposal(trace, edit) : undefined
  const detail = [
    `${owner} ${JSON.stringify(context.projectName ?? identity.principal.projectId)}`,
    `${ko ? '프로필' : 'Profile'} ${JSON.stringify(profileId)}`,
    `${ko ? '작업 공간' : 'Workspace'} ${JSON.stringify(scope.workspace)}`,
    ...(scope.kind === 'project'
      ? [
          ko
            ? '이 프로젝트에서 권한이 있는 다른 작업 공간의 편집자도 원문과 초안, 이력을 볼 수 있습니다. 공개한 기록은 허용된 CLI와 채팅 세션에서도 읽을 수 있습니다.'
            : 'Editors in eligible sibling workspaces can see sources, drafts and history. Authorized CLI and chat sessions can read published records.'
        ]
      : []),
    ...(revision ? [`${ko ? '대상 버전' : 'Target revision'} ${revision}`] : []),
    '',
    ...(proposal
      ? [
          `${ko ? '모델 제안' : 'Model suggestion'} · ${proposal.provider} / ${proposal.model} · ${proposal.runId}`,
          [proposal.from, proposal.relation, proposal.to]
            .map((value) => JSON.stringify(value))
            .join(' → '),
          proposal.edited
            ? ko
              ? '직접 수정한 관계'
              : 'Your edited relationship'
            : ko
              ? '검토한 관계'
              : 'Reviewed relationship'
        ]
      : []),
    [fact.from, fact.relation, fact.to].map((value) => JSON.stringify(value)).join(' → '),
    `${ko ? '출처 제목' : 'Title'} ${JSON.stringify(fact.title)}`,
    `${ko ? '근거 구절' : 'Passage'} [${fact.start}, ${fact.end}) ${quote}`,
    ...conditions,
    ...(edit.op === 'save'
      ? [`${ko ? '원문' : 'Full source'} ${JSON.stringify(edit.source)}`]
      : []),
    '',
    edit.op === 'remove'
      ? ko
        ? '변경 이력은 남습니다. 이전 버전은 대신 표시되지 않습니다.'
        : 'Keep the complete history. No other revision will take its place.'
      : edit.available && perspective
        ? ko
          ? '원문과 버전을 이 프로필에 보관합니다. 조건을 충족할 때만 관계와 근거를 표시합니다. 대체된 버전에 의존하는 관점은 다시 검토해야 합니다.'
          : 'Keep this revision and source in this profile. Show the relationship and evidence when the conditions match. Review dependent perspectives again after replacing a revision.'
        : edit.available
          ? ko
            ? `이 프로필에 원문과 버전을 보관합니다. 로컬 ${destination}에 이 버전을 표시하고 기존 버전은 제외합니다.`
            : `Keep the source and revision in this profile. Include this revision in the local ${destination}, replacing any previously included revision of this fact.`
          : ko
            ? `이 프로필에 원문과 초안을 보관합니다. 로컬 ${destination} 보기는 그대로 유지됩니다.`
            : `Keep this source and draft in this profile. Leave the current local ${destination} unchanged.`
  ].join('\n')
  const { response } = await dialog.showMessageBox(window, {
    type: 'question',
    message: `${action}?`,
    detail,
    buttons: [ko ? '취소' : 'Cancel', action],
    cancelId: 0,
    defaultId: 0,
    signal
  })
  context.check()
  requireThat(!window.isDestroyed(), 'denied')
  return response === 1
}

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
  const isolationNote =
    route.isolation === 'read-only-sandbox'
      ? ko
        ? '읽기 전용 샌드박스 실행 · 저장 시 제한 출처(검토 전용)로 기록'
        : 'Read-only sandbox · saved revisions marked restricted for manual review'
      : ko
        ? '도구 차단 격리 실행'
        : 'Tool-free isolated execution'
  const { response } = await dialog.showMessageBox(window, {
    type: 'question',
    message: ko ? '선택한 구절을 이 모델에 보낼까요?' : 'Send the selected passage to this model?',
    detail: [
      `${owner} ${JSON.stringify(context.projectName ?? context.identity.principal.projectId)}`,
      `${ko ? '프로필' : 'Profile'} ${JSON.stringify(context.profileId)} · ${ko ? '작업 공간' : 'Workspace'} ${JSON.stringify(context.scope.workspace)}`,
      `${agentLabel} · ${modelLabel} (${route.provider}) · ${isolationNote}`,
      `UTF-8 [${first}, ${first + Buffer.byteLength(passage)})`,
      JSON.stringify(passage),
      ko
        ? '선택한 구절만 보내 관계를 제안받습니다. 요금이 부과될 수 있습니다. 저장하려면 다시 검토하고 확인하세요.'
        : 'Send only this passage for a suggested relationship. Charges may apply. Review and confirm separately before saving.'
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
