import { useTranslate } from '@/i18n/use-translate'

export function useProcessingLabels() {
  const t = useTranslate()
  return {
    unprovisionedHint: t(
      'investment.processor.unprovisionedHint',
      'Open World to finish setup before choosing a model.'
    ),
    sectionTitle: t('investment.processor.sectionTitle', 'AI extraction model'),
    choice: t('investment.processor.choice', 'World model'),
    auto: t('investment.processor.auto', 'Auto'),
    automaticHint: t(
      'investment.processor.automaticHint',
      'Use a lightweight model from a connected account. You approve each passage before sending.'
    ),
    noLightweight: t(
      'investment.processor.noLightweight',
      'No lightweight model is available from a connected account. You can still add records directly.'
    ),
    off: t('investment.processor.off', 'Off'),
    unavailable: t(
      'investment.processor.unavailable',
      'World processing is unavailable. Check the local host and access.'
    ),
    noModel: t('investment.processor.noModel', 'No authorized processing model is available.'),
    empty: t(
      'investment.processor.empty',
      'No authorized processing models or accounts are available.'
    ),
    account: t(
      'investment.processor.account',
      'The account for this agent is unavailable or has changed.'
    ),
    model: t(
      'investment.processor.model',
      'The saved model is unavailable. Choose another model or turn processing off.'
    ),
    stale: t(
      'investment.processor.stale',
      'Check settings and access. Refresh the status or reopen records before retrying.'
    )
  }
}
export type ProcessingLabels = ReturnType<typeof useProcessingLabels>
