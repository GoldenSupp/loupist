import type { CatalogAsset } from './asset-catalog'
import type { AssetSelection } from './asset-selection'
import type { PortfolioTarget } from './portfolio/desktop'

export type AssetFields = { name: string; market: string; currency: string }
export type AssetMatch = { candidate: CatalogAsset; token: string; stale: boolean }
export type WatchEntry = {
  id: string
  refreshDue?: boolean
  selection?: AssetSelection
  asset: AssetFields & { candidate?: CatalogAsset }
  status: 'manual' | 'current' | 'stale' | 'changed' | 'missing'
}
export type AssetRequest =
  | { action: 'open'; target: PortfolioTarget }
  | { action: 'read' | 'close'; grantId: string }
  | { action: 'search'; grantId: string; query: string; limit?: number }
  | { action: 'reuse'; grantId: string; id: string; revision: string }
  | { action: 'save'; grantId: string; entry: AssetFields; token?: string }
  | { action: 'remove'; grantId: string; id: string }

export type AssetReply =
  | {
      action: 'list'
      grantId: string
      entries: WatchEntry[]
      reused?: { id: string; token: string }
    }
  | { action: 'matches'; grantId: string; matches: AssetMatch[] }
  | { action: 'changed' | 'unavailable'; grantId: string }

export type AssetDelivery = { requestId: string; deliveryId: string; reply: AssetReply }

export type DesktopAssets = {
  request: (
    command: AssetRequest | { action: 'cancelOpen'; attempt: string },
    attempt?: string
  ) => Promise<AssetReply | null>
  onRevoked: (listener: (grantId: string) => void) => () => void
}
