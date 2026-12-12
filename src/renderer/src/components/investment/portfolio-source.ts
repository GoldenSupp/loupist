import { createContext } from 'react'
import type { ConversationPortfolio } from '../../../../shared/portfolio/conversation'

export const PortfolioSource = createContext<ConversationPortfolio | null>(null)
