import type { InvestmentModel } from './investment-context'
import { workspaceKey, type KnowledgeView } from './investment-state'
import { KnowledgeHub } from './KnowledgeHub'
import type { PaperPane } from './PaperPortfolio'
import { PortfolioSurface } from './PortfolioSurface'

export function PortfolioSection({
  model,
  paper,
  paneTabId
}: {
  model: InvestmentModel
  paper?: PaperPane
  paneTabId?: string
}): React.JSX.Element {
  return (
    <PortfolioSurface
      key={workspaceKey(model.scope)}
      model={model}
      paper={paper}
      paneTabId={paneTabId}
    />
  )
}

export function KnowledgeSection({
  model,
  view,
  paneTabId
}: {
  model: InvestmentModel
  view: KnowledgeView
  paneTabId?: string
}): React.JSX.Element {
  const initialTab = view === 'lens' ? 'lens' : view === 'custom' ? 'custom' : 'world'
  return (
    <KnowledgeHub key={initialTab} model={model} initialTab={initialTab} paneTabId={paneTabId} />
  )
}

export function KnowledgeOverview({
  model,
  paneTabId
}: {
  model: InvestmentModel
  paneTabId?: string
}): React.JSX.Element {
  return <KnowledgeHub key="knowledge" model={model} initialTab="world" paneTabId={paneTabId} />
}
