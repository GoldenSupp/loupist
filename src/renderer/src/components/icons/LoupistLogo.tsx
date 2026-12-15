import type { SVGProps } from 'react'
import loupistIconUrl from '../../../../../resources/icon.png'

const LOUPIST_MARK_PATH =
  'M 50.56 42.53 A 24.00 24.00 0 1 1 52.18 38.21 L 47.62 33.65 A 11.00 11.00 0 1 0 44.65 36.62 Z M 31.30 27.50 A 7.20 7.20 0 1 0 45.70 27.50 A 7.20 7.20 0 1 0 31.30 27.50 Z M 36.10 27.50 A 2.40 3.90 0 1 0 40.90 27.50 A 2.40 3.90 0 1 0 36.10 27.50 Z M 18.40 27.50 A 2.60 4.20 0 1 0 23.60 27.50 A 2.60 4.20 0 1 0 18.40 27.50 Z M 21.0 41.2 A 1.7 1.7 0 0 1 23.4 40.6 Q 28.5 44.3 33.6 40.6 A 1.7 1.7 0 0 1 36.0 43.0 Q 28.5 48.2 21.0 43.0 A 1.7 1.7 0 0 1 21.0 41.2 Z'

export function LoupistAppIcon({
  className,
  alt = '',
  'aria-hidden': ariaHidden
}: {
  className?: string
  alt?: string
  'aria-hidden'?: boolean | 'true' | 'false'
}): React.JSX.Element {
  return <img src={loupistIconUrl} alt={alt} aria-hidden={ariaHidden} className={className} />
}

export function LoupistMark(props: SVGProps<SVGSVGElement>): React.JSX.Element {
  return (
    <svg viewBox="0 0 64 64" fill="currentColor" xmlns="http://www.w3.org/2000/svg" {...props}>
      <path fillRule="evenodd" d={LOUPIST_MARK_PATH} />
    </svg>
  )
}
