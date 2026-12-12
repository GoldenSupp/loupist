import type { AssetSelection } from '../asset-selection'
import type { PortfolioRequest } from './desktop'
import type { Holding, PortfolioView } from './portfolio'

export type PublicReference = { rowId: string; selection: AssetSelection }

export type SavedRequest =
  | { action: 'choices'; grantId: string; reviewId: string }
  | { action: 'choose'; grantId: string; reviewId: string; rowId: string; revision: string }
  | PortfolioRequest
  | { action: 'remove'; grantId: string; revision: number; positionId: string }

export type SavedReview = {
  reviewId: string
  choices?: PublicReference[]
  selected?: PublicReference
  before: Holding | null
  after: Holding | null
}

export type SavedReply = {
  view: PortfolioView
  references: (PublicReference & { positionId: string })[]
  destination: { profile: string; owner: string }
  review: SavedReview | null
  delivery: string
}
