import type { PortfolioTarget } from '../../shared/portfolio/desktop'
import { key, requireThat } from './contract'
import type { GraphDestination } from './graph/desktop'

type Generation = { id: string; createdAt: number }

// Session, workspace and journal epoch fence live grants, never persisted ownership.
export function watchlistScope(
  installation: string,
  profile: Generation,
  kind: PortfolioTarget['kind'],
  owner: Generation
) {
  requireThat(
    installation &&
      profile.id &&
      owner.id?.trim() &&
      Number.isSafeInteger(profile.createdAt) &&
      Number.isSafeInteger(owner.createdAt),
    'denied'
  )
  return key(
    'desktop.watchlist',
    installation,
    profile.id,
    profile.createdAt,
    'local',
    kind,
    owner.id,
    owner.createdAt
  )
}

export function worldDestination(
  installation: string,
  profileId: string,
  author: string,
  scope: GraphDestination
) {
  requireThat(installation && profileId && author && scope.owner?.trim(), 'denied')
  return key(
    'world.destination',
    installation,
    profileId,
    author,
    scope.host,
    scope.kind,
    scope.owner,
    scope.view
  )
}
