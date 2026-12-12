import { createContext, useContext } from 'react'
import type { PortfolioInput } from './portfolio-input'

export const PortfolioSource = createContext<(PortfolioInput & { paneTabId: string }) | null>(null)

export function usePanePortfolio(paneTabId?: string | null) {
  const source = useContext(PortfolioSource)
  return source && source.paneTabId === paneTabId && !source.signal.aborted ? source : null
}
