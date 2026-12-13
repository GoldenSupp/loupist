import type { OnboardingState } from '../../../../shared/onboarding/onboarding-state-types'
import { LoupistWelcomeFlow } from './LoupistWelcomeFlow'

type OnboardingFlowProps = {
  onboarding: OnboardingState
  onOnboardingChange: (state: OnboardingState) => void
}

export default function OnboardingFlow({
  onboarding,
  onOnboardingChange
}: OnboardingFlowProps): React.JSX.Element {
  return <LoupistWelcomeFlow onboarding={onboarding} onOnboardingChange={onOnboardingChange} />
}
