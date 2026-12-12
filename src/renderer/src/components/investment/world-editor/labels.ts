import { useIntlLocale, useTranslate } from '@/i18n/use-translate'

export function useEditorLabels(lens = false) {
  const t = useTranslate()
  const ko = useIntlLocale().split('-')[0] === 'ko'
  const labels = {
    title: ko ? '로컬 World 기록' : t('investment.worldEditor.title', 'Local World records'),
    intro: ko
      ? 'World 옆에 내 대화를 열고 여기에서 선택하세요. 저장한 기록은 이 기기에만 남습니다.'
      : t(
          'investment.worldEditor.intro',
          'Open your own conversation beside World, then choose it here. Saved records stay on this device.'
        ),
    open: ko ? '기록 관리' : t('investment.worldEditor.open', 'Manage records'),
    project: ko ? '프로젝트' : t('investment.worldEditor.project', 'Project'),
    bot: ko ? '독립 봇' : t('investment.worldEditor.bot', 'Standalone bot'),
    close: ko ? '닫기' : t('investment.worldEditor.close', 'Close'),
    unavailable: ko
      ? '로컬 기록을 열 수 없습니다. 작업 공간과 대화를 확인한 후 다시 여세요.'
      : t(
          'investment.worldEditor.unavailable',
          'Local records are unavailable. Check this workspace and conversation, then reopen.'
        ),
    revoked: ko
      ? '접근 권한이 변경되었습니다. 다시 열어 저장된 버전을 확인하세요.'
      : t(
          'investment.worldEditor.revoked',
          'Access changed. Reopen to check which revisions are saved.'
        ),
    uncertain: ko
      ? '로컬 저장소에 변경 사항이 반영됐는지 확인할 수 없습니다. 다시 열어 저장된 버전을 확인한 후 재시도하세요.'
      : t(
          'investment.worldEditor.uncertain',
          'Could not confirm the change in local storage. Reopen and check the saved revisions before retrying.'
        ),
    inspect: ko
      ? '이전 요청의 결과를 확인하지 못했습니다. 다시 시도하거나 새로 저장하기 전에 아래 기록을 확인하세요.'
      : t(
          'investment.worldEditor.inspect',
          'The previous result is unknown. Check the revisions below before retrying or saving a new change.'
        ),
    revise: ko ? '새 요청으로 수정' : t('investment.worldEditor.revise', 'Edit as a new request'),
    retryInclude: ko
      ? '같은 요청을 다시 시도하려면 이 버전을 포함할지 다시 확인하세요.'
      : t(
          'investment.worldEditor.retryInclude',
          'Confirm inclusion again to retry the same request.'
        ),
    pending: ko
      ? '로컬 저장소 확인 중…'
      : t('investment.worldEditor.pending', 'Checking local storage…'),
    new: ko ? '사실 추가' : t('investment.worldEditor.new', 'Add a fact'),
    empty: ko
      ? '이 대화에 저장된 버전이 없습니다.'
      : t('investment.worldEditor.empty', 'No saved revisions in this conversation.'),
    resume: ko
      ? '저장하지 않은 내용 이어 쓰기'
      : t('investment.worldEditor.resume', 'Resume unsaved changes'),
    discard: ko ? '변경 사항 버리기' : t('investment.worldEditor.discard', 'Discard changes'),
    history: ko ? '저장된 버전' : t('investment.worldEditor.history', 'Saved revisions'),
    source: ko ? '원문' : t('investment.worldEditor.source', 'Source text'),
    name: ko ? '출처 제목' : t('investment.worldEditor.name', 'Source title'),
    passage: ko
      ? '원문에서 근거가 되는 구절을 선택한 후 아래 버튼을 누르세요.'
      : t(
          'investment.worldEditor.passage',
          'Select a supporting passage in the text, then use the selection.'
        ),
    use: ko ? '선택 구절 사용' : t('investment.worldEditor.use', 'Use selection'),
    invalidPassage: ko
      ? '글자가 잘리지 않도록 공백이 아닌 구절을 선택하세요.'
      : t(
          'investment.worldEditor.invalidPassage',
          'Select a nonblank passage without splitting a character.'
        ),
    quote: ko ? '근거 구절' : t('investment.worldEditor.quote', 'Supporting passage'),
    from: ko ? '시작 대상' : t('investment.worldEditor.from', 'From'),
    relation: ko ? '관계 이름' : t('investment.worldEditor.relation', 'Directed relation'),
    to: ko ? '도착 대상' : t('investment.worldEditor.to', 'To'),
    limit: ko
      ? '일반 텍스트로 입력하세요. 원문과 제목을 포함한 각 이름에 바이트 제한이 있습니다.'
      : t(
          'investment.worldEditor.limit',
          'Use plain text. Byte limits apply to the source and each label, including the title.'
        ),
    invalid: ko
      ? '바이트 제한을 확인하고 제어 문자와 이름 앞뒤의 공백을 지우세요.'
      : t(
          'investment.worldEditor.invalid',
          'Check the byte limits and remove control characters or spaces at the ends of labels.'
        ),
    bytes: ko ? '바이트' : t('investment.worldEditor.bytes', 'bytes'),
    review: ko ? '사실 검토' : t('investment.worldEditor.review', 'Review fact'),
    edit: ko ? '수정' : t('investment.worldEditor.edit', 'Edit'),
    cancel: ko ? '취소' : t('investment.worldEditor.cancel', 'Cancel'),
    correction: ko ? '새 버전 작성' : t('investment.worldEditor.correction', 'Create a revision'),
    include: ko
      ? '이 버전을 이 대화의 로컬 World 보기에 포함'
      : t(
          'investment.worldEditor.include',
          'Include this revision in this conversation’s local World view'
        ),
    draftHint: ko
      ? '초안을 저장하면 로컬 보기는 그대로 유지됩니다. 수정본을 포함하면 보기에 표시되는 버전이 바뀌고 이전 기록은 남습니다.'
      : t(
          'investment.worldEditor.draftHint',
          'A draft leaves the local view unchanged. Including a correction replaces the previous version in the view. Saved history stays intact.'
        ),
    save: ko ? '초안 저장' : t('investment.worldEditor.save', 'Save draft'),
    saveInclude: ko ? '저장하고 포함' : t('investment.worldEditor.saveInclude', 'Save and include'),
    remove: ko ? 'World에서 제외' : t('investment.worldEditor.remove', 'Remove from World'),
    confirmRemove: ko
      ? '이 버전을 로컬 보기에서 제외할까요? 저장 기록은 남으며 이전 버전으로 대체되지 않습니다.'
      : t(
          'investment.worldEditor.confirmRemove',
          'Remove this revision from the local view? History stays saved. No earlier revision will take its place.'
        ),
    included: ko ? '로컬 World에 포함됨' : t('investment.worldEditor.included', 'In local World'),
    excluded: ko
      ? '로컬 World에 미포함'
      : t('investment.worldEditor.excluded', 'Outside local World'),
    current: ko ? '최신' : t('investment.worldEditor.current', 'Latest'),
    saved: ko ? '로컬에 저장됨' : t('investment.worldEditor.saved', 'Saved locally'),
    removed: ko
      ? '로컬 World에서 제외됨'
      : t('investment.worldEditor.removed', 'Removed from local World'),
    receipt: ko ? '확인 번호' : t('investment.worldEditor.receipt', 'Receipt'),
    revision: ko ? '버전' : t('investment.worldEditor.revision', 'Revision'),
    previous: ko ? '기준 버전' : t('investment.worldEditor.previous', 'Based on'),
    back: ko ? '버전 목록으로' : t('investment.worldEditor.back', 'Back to revisions'),
    declined: ko
      ? '확인을 취소했습니다.'
      : t('investment.worldEditor.declined', 'Confirmation cancelled.'),
    rejected: ko
      ? '변경 사항을 반영할 수 없습니다. 출처와 이름, 최신 버전을 확인하세요.'
      : t(
          'investment.worldEditor.rejected',
          'This change was rejected. Check the source, labels and latest revision.'
        ),
    pendingWrite: ko
      ? '확인 및 로컬 저장 대기 중…'
      : t('investment.worldEditor.pendingWrite', 'Waiting for confirmation and local storage…'),
    retry: ko ? '같은 변경 다시 시도' : t('investment.worldEditor.retry', 'Retry the same change')
  }
  if (!lens) {
    return labels
  }
  return {
    ...labels,
    title: ko ? '내 Lens 관점' : 'My Lens perspectives',
    intro: ko
      ? '옆 창의 내 대화를 선택하세요. 직접 검토하고 포함한 버전만 Lens에 반영됩니다. 초안은 이 기기에 보관합니다.'
      : 'Choose your chat in the adjacent pane. Lens uses only revisions you review and include here. Drafts stay on this device.',
    empty: ko
      ? '아직 저장된 관점이 없습니다. 직접 검토하고 포함한 버전이 있어야 Lens를 열 수 있습니다.'
      : 'No perspectives saved yet. Review and include a revision to open Lens.',
    new: ko ? '관점 추가' : 'Add a perspective',
    open: ko ? '관점 관리' : 'Manage perspectives',
    review: ko ? '관점 검토' : 'Review perspective',
    passage: ko
      ? '단위 바로 앞의 수치 전체를 선택하세요. 숫자 0~9, 맨 앞의 - 기호, 소수점만 허용됩니다. 자릿수 구분 기호와 지수 표기는 사용할 수 없습니다.'
      : 'Select the entire number before the unit. Use digits 0–9, an optional leading minus (-) and an optional decimal fraction. Grouping and exponents are unsupported.',
    include: ko
      ? '이 대화의 로컬 Lens에서 이 버전과 근거를 조건에 따라 표시'
      : 'Show this revision and evidence in this chat’s local Lens when its conditions match',
    included: ko ? 'Lens 평가에 포함됨' : 'Included for Lens evaluation',
    excluded: ko ? 'Lens 평가에서 제외됨' : 'Outside Lens evaluation',
    remove: ko ? 'Lens에서 제외' : 'Remove from Lens',
    removed: ko ? 'Lens에서 제외됨' : 'Removed from Lens',
    draftHint: ko
      ? '초안은 Lens를 바꾸지 않습니다. 수치나 단위가 불분명한 이전 버전은 수정할 때까지 표시되지 않습니다. 수정본을 포함하면 이전 버전을 참조하는 관점은 다시 검토할 때까지 표시되지 않습니다.'
      : 'Drafts leave Lens unchanged. Older readings without a complete number and matching unit stay hidden until corrected. Replacing a revision hides perspectives that depend on it until you review them again.'
  }
}
export type Labels = ReturnType<typeof useEditorLabels>
