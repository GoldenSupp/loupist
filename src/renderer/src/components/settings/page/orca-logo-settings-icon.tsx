import type { LucideProps } from 'lucide-react'
import { LoupistMark } from '@/components/icons/LoupistLogo'
import { cn } from '@/lib/class-names'

export function OrcaLogoSettingsIcon({ className }: LucideProps): React.JSX.Element {
  return <LoupistMark className={cn('size-4', className)} aria-hidden="true" />
}
