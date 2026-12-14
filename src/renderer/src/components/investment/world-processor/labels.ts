import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
export function useProcessingLabels() {
  const ko = useIntlLocale().split('-')[0] === 'ko'
  const t = useTranslate()
  return {
    title: ko ? 'World 처리 설정' : t('investment.processor.title', 'World processor'),
    info: ko
      ? '이 프로젝트 또는 독립 봇에서 사용할 모델을 선택하세요. 사실은 언제든 직접 입력할 수 있습니다.'
      : t(
          'investment.processor.info',
          'Choose a model for this project or standalone bot. You can always enter facts by hand.'
        ),
    chat: ko ? '대화 모델' : t('investment.processor.chat', 'Conversation model'),
    separate: ko
      ? '대화 모델은 대화에서 변경하세요. World는 선택된 에이전트로 격리된 추출을 실행합니다.'
      : t(
          'investment.processor.separate',
          'Change the conversation model in the chat. World runs isolated extraction with your chosen agent.'
        ),
    isolationToolFree: t('investment.processor.isolationToolFree', 'Tool-free isolated'),
    isolationReadOnly: t(
      'investment.processor.isolationReadOnly',
      'Read-only sandbox (review-only)'
    ),
    isolationReadOnlyHint: t(
      'investment.processor.isolationReadOnlyHint',
      'This agent runs in a read-only sandbox instead of tool-free mode. Suggestions require manual review and are marked as restricted provenance.'
    ),
    unprovisionedHint: t(
      'investment.processor.unprovisionedHint',
      'Connect or save a first World entry in this workspace to persist a default model.'
    ),
    sectionTitle: t('investment.processor.sectionTitle', 'AI extraction model'),
    sectionHint: t(
      'investment.processor.sectionHint',
      'Uses configured agents. All extracted facts require review before saving.'
    ),
    missing: ko ? '모델 확인 불가' : t('investment.processor.missing', 'Model unavailable'),
    choice: ko ? 'World 모델' : t('investment.processor.choice', 'World model'),
    current: ko ? '저장된 World 모델' : t('investment.processor.current', 'Saved World model'),
    off: ko ? '사용 안 함' : t('investment.processor.off', 'Off'),
    save: ko ? '처리 설정 저장' : t('investment.processor.save', 'Save processor'),
    refresh: ko ? '상태 새로고침' : t('investment.processor.refresh', 'Refresh status'),
    pending: ko ? '설정 확인 중…' : t('investment.processor.pending', 'Checking settings…'),
    saving: ko ? '설정 저장 중…' : t('investment.processor.saving', 'Saving settings…'),
    disabled: ko
      ? 'World 처리가 꺼져 있습니다.'
      : t('investment.processor.disabled', 'Processing is off.'),
    unavailable: ko
      ? 'World 처리를 사용할 수 없습니다. 로컬 호스트와 접근 권한을 확인하세요.'
      : t(
          'investment.processor.unavailable',
          'World processing is unavailable. Check the local host and access.'
        ),
    noModel: ko
      ? '허용된 처리 모델이 없습니다.'
      : t('investment.processor.noModel', 'No authorized processing model is available.'),
    request: ko ? '요청 번호' : t('investment.processor.request', 'Request'),
    empty: ko
      ? '사용이 허용된 처리 모델이나 계정이 없습니다.'
      : t(
          'investment.processor.empty',
          'No authorized processing models or accounts are available.'
        ),
    account: ko
      ? '선택한 에이전트 계정을 사용할 수 없거나 변경되었습니다.'
      : t(
          'investment.processor.account',
          'The account for this agent is unavailable or has changed.'
        ),
    model: ko
      ? '저장된 모델을 사용할 수 없습니다. 다른 모델을 선택하거나 처리를 끄세요.'
      : t(
          'investment.processor.model',
          'The saved model is unavailable. Choose another model or turn processing off.'
        ),
    ready: ko ? '준비됨' : t('investment.processor.ready', 'Ready'),
    running: ko ? '구절 처리 중…' : t('investment.processor.running', 'Processing the passage…'),
    cancelled: ko
      ? '취소했습니다. World에 저장된 내용은 없습니다.'
      : t('investment.processor.cancelled', 'Cancelled. Nothing was saved to World.'),
    failed: ko
      ? '처리하지 못했습니다. 모델을 확인하고 다시 시도하세요.'
      : t('investment.processor.failed', 'Processing failed. Check the model and try again.'),
    unknown: ko
      ? '이전 결과를 확인할 수 없습니다. 다시 시도하면 새 요청을 보냅니다.'
      : t(
          'investment.processor.unknown',
          'The previous outcome is unknown. Retrying sends a new request.'
        ),
    completed: ko
      ? '처리가 끝났습니다. 제안은 검토 후 직접 저장해야 합니다.'
      : t(
          'investment.processor.completed',
          'Processing finished. Suggestions require a separate review and save.'
        ),
    consent: ko
      ? '확인 또는 처리 대기 중…'
      : t('investment.processor.consent', 'Waiting for confirmation or processing…'),
    stop: ko ? '중지' : t('investment.processor.stop', 'Stop'),
    stopping: ko ? '중지 요청 중…' : t('investment.processor.stopping', 'Stop requested…'),
    send: ko ? '선택 구절 보내기' : t('investment.processor.send', 'Send selected passage'),
    retry: ko
      ? '선택 구절로 다시 시도'
      : t('investment.processor.retry', 'Retry with selected passage'),
    run: ko ? '실행 번호' : t('investment.processor.run', 'Run'),
    share: ko
      ? '선택한 모델이 아래 구절과 함께 두 대상의 이름과 관계 방향을 제안하라는 지시를 보냅니다. 제공업체가 구절을 보관할 수 있습니다.'
      : t(
          'investment.processor.share',
          'World will send the passage below with instructions to suggest two labels and a directed relation. The provider may retain it.'
        ),
    target: ko ? '선택한 모델' : t('investment.processor.target', 'Selected model'),
    hint: ko
      ? '출처 제목을 입력하고 근거 구절을 먼저 선택하세요.'
      : t(
          'investment.processor.hint',
          'Enter a source title and select a supporting passage first.'
        ),
    history: ko
      ? '사실을 추가하거나 버전을 수정할 때 구절을 선택할 수 있습니다.'
      : t('investment.processor.history', 'Add a fact or edit a revision to select a passage.'),
    stale: ko
      ? '설정이나 접근 권한을 확인하세요. 새로고침 후에도 문제가 있으면 기록을 다시 여세요.'
      : t(
          'investment.processor.stale',
          'Check settings and access. Refresh the status or reopen records before retrying.'
        ),
    invalid: ko
      ? '원문과 선택 구절을 확인한 후 다시 시도하세요.'
      : t('investment.processor.invalid', 'Check the source and selection before trying again.'),
    error: ko
      ? '결과를 확인하지 못했습니다. 새로고침하여 최신 상태를 확인하세요.'
      : t(
          'investment.processor.error',
          'Could not confirm the result. Refresh to check the latest status.'
        ),
    reject: ko ? '제안 거절' : t('investment.processor.reject', 'Reject suggestion'),
    suggestion: ko ? '모델 제안' : t('investment.processor.suggestion', 'Processor suggestion'),
    edited: ko ? '직접 수정함' : t('investment.processor.edited', 'Edited by you'),
    review: ko
      ? '제안을 근거 구절과 대조하세요. 제안을 수정하거나 거절할 수 있습니다. 거절하거나 출처 제목, 원문 또는 구절을 바꾸면 직접 입력한 이름으로 돌아갑니다.'
      : t(
          'investment.processor.review',
          'Check the suggestion against the passage. Correct the fields below. Rejecting or changing the title, source or passage restores your own labels.'
        ),
    retrySave: ko
      ? '같은 제안의 저장을 다시 시도합니다. 먼저 저장 기록을 확인하세요.'
      : t(
          'investment.processor.retrySave',
          'Retrying the same reviewed suggestion. Check the saved history first.'
        ),
    unsaved: ko
      ? '구절을 보내기 전에 변경한 설정을 저장하세요.'
      : t('investment.processor.unsaved', 'Save the new choice before sending a passage.')
  }
}
export type ProcessingLabels = ReturnType<typeof useProcessingLabels>
