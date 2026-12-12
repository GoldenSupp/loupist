import { useIntlLocale, useTranslate } from '@/i18n/use-translate'

export function useGraphLabels() {
  const t = useTranslate()
  const locale = useIntlLocale()
  const ko = locale.split('-')[0] === 'ko'
  const formatter = new Intl.NumberFormat(locale)
  return {
    number: formatter.format,
    userEvidence: ko ? '사용자 입력 · 제공자 검증 없음' : 'User-entered · No provider verification',
    userUnit: ko ? '직접 지정한 단위 (원문 표기 일치)' : 'Declared unit (text match only)',
    userMeasurement: ko ? '직접 입력한 측정 항목' : 'User-entered measurement',
    userTitle: ko ? '직접 입력한 제목' : 'User-entered title',
    unavailable: ko
      ? '이 범위에서 관계도를 볼 수 없습니다.'
      : t('investment.graph.unavailable', 'Graph unavailable in this scope.'),
    missing: ko
      ? '선택한 판본을 더 이상 볼 수 없습니다.'
      : t('investment.graph.missing', 'The selected revision is no longer available.'),
    empty: ko ? '표시할 기록이 없습니다.' : t('investment.graph.empty', 'No records to show.'),
    overview: ko ? '그룹' : t('investment.graph.overview', 'Groups'),
    records: ko ? '기록' : t('investment.graph.records', 'Records'),
    evidence: ko ? '근거' : t('investment.graph.evidence', 'Evidence'),
    snapshot: ko ? '반영 판본' : t('investment.graph.snapshot', 'Published revision'),
    graph: ko ? '관계도' : t('investment.graph.diagram', 'Graph'),
    list: ko ? '목록' : t('investment.graph.list', 'List'),
    links: ko ? '관계' : t('investment.graph.links', 'Relationships'),
    inbound: ko ? '들어오는 관계' : t('investment.graph.inbound', 'Incoming'),
    outbound: ko ? '나가는 관계' : t('investment.graph.outbound', 'Outgoing'),
    internal: ko ? '그룹 내부' : t('investment.graph.internal', 'Within group'),
    previous: ko ? '이전' : t('investment.graph.previous', 'Previous'),
    next: ko ? '다음' : t('investment.graph.next', 'Next'),
    corrected: ko ? '정정됨' : t('investment.graph.corrected', 'Corrected'),
    author: ko ? '작성자' : t('investment.graph.author', 'Author'),
    validFrom: ko ? '유효 시작' : t('investment.graph.validFrom', 'Valid from'),
    validUntil: ko ? '유효 종료' : t('investment.graph.validUntil', 'Valid until'),
    publishedAt: ko ? '공표 시각' : t('investment.graph.publishedAt', 'Published'),
    recordedAt: ko ? '기록 시각' : t('investment.graph.recordedAt', 'Recorded'),
    sources: ko ? '원문 인용' : t('investment.graph.sources', 'Source passages'),
    inspect: ko ? '관계 근거' : t('investment.graph.inspect', 'Relationship evidence'),
    explore: ko ? '그룹 열기' : t('investment.graph.explore', 'Open group')
  }
}

export type Labels = ReturnType<typeof useGraphLabels>
