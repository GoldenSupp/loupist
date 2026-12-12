import { useLayoutEffect, useSyncExternalStore, type RefObject } from 'react'
import { shallow } from 'zustand/vanilla/shallow'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { selectFrontTab } from '@/store/slices/tabs/active-tab-selection'
import { readBots, subscribeToBotChanges } from '@/lib/bot-catalog-snapshot'
import { readBotGroups, subscribeToBotGroupChanges } from '@/lib/bot-group-catalog-snapshot'
import { isStructuredTab } from '../../../../shared/agent-session/view/structured-agent-session-tab'
import { resolveWorkspaceAgent } from '../../../../shared/bots/workspace-agent-resolution'
import { botOfHomeWorkspace } from '../../../../shared/bots/bot-homes'
import type {
  ConversationPortfolio,
  PortfolioProposal
} from '../../../../shared/portfolio/conversation'
import { Button } from '../ui/button'
import { resolveTabGroupEdgesById } from '../tab-group/panel/tab-group-frame'
import type { InvestmentModel } from './investment-context'
import { viewEntity } from './investment-state'
import { ownsPortfolioSession } from './portfolio-input'

type ConversationBinding = Pick<
  ConversationPortfolio,
  'paneTabId' | 'sessionTabId' | 'agent' | 'signal'
> & {
  current: Parameters<typeof ownsPortfolioSession>[2]['current']
}

export function inPortfolioSplit(
  model: InvestmentModel,
  source: ConversationBinding,
  target: string | null,
  view: 'portfolio' | 'setup' | 'world' | 'lens' = 'portfolio'
) {
  const state = useAppStore.getState()
  const { scope } = model
  const { workspace, host } = scope
  const { current, paneTabId, sessionTabId } = source
  const pane = selectFrontTab(state)
  const auth = state.orcaProfileAuthStatus
  if (
    source.signal.aborted ||
    auth?.managedGate?.blocked ||
    auth?.credentialError ||
    auth?.state === 'reconnect-required' ||
    !pane ||
    pane.id !== paneTabId ||
    pane.contentType !== 'investment' ||
    pane.entityId !== viewEntity(scope, view) ||
    pane.worktreeId !== workspace ||
    pane.executionHostId !== host ||
    state.activeGroupIdByWorktree[workspace] !== pane.groupId ||
    (target !== null && target !== current.sessionId) ||
    !ownsPortfolioSession(state, scope, source) ||
    !model.canUseSession(current.sessionId) ||
    botOfHomeWorkspace(readBotGroups(), workspace) ||
    (scope.kind === 'bot' &&
      resolveWorkspaceAgent(readBots(), workspace, host)?.agent.chatSessionId !==
        scope.agent?.chatSessionId)
  ) {
    return false
  }
  const chat = state.unifiedTabsByWorktree[workspace].find((tab) => tab.id === sessionTabId)
  const leaves = resolveTabGroupEdgesById(state.layoutByWorktree?.[workspace])
  return (
    !!chat &&
    isStructuredTab(chat) &&
    chat.entityId === current.sessionId &&
    state.unifiedTabsByWorktree[workspace].filter(
      (tab) => isStructuredTab(tab) && tab.entityId === current.sessionId
    ).length === 1 &&
    chat.groupId !== pane.groupId &&
    leaves.has(pane.groupId) &&
    leaves.has(chat.groupId) &&
    state.groupsByWorktree[workspace]?.find((group) => group.id === chat.groupId)?.activeTabId ===
      chat.id
  )
}

function inScope(model: InvestmentModel, source: ConversationPortfolio, target: string | null) {
  const { current } = source
  return (
    current.origin === 'conversation' &&
    current.accountId === null &&
    current.mode === 'paper' &&
    inPortfolioSplit(model, source, target)
  )
}

export function useConversationHolding(
  model: InvestmentModel,
  source: ConversationPortfolio,
  target: string | null
) {
  const snapshot = useSyncExternalStore(source.subscribe, source.getSnapshot)
  useLayoutEffect(() => {
    function verify() {
      if (!inScope(model, source, target)) {
        source.close()
      }
    }
    verify()
    if (source.signal.aborted) {
      return
    }
    const stopStore = useAppStore.subscribe(verify)
    const stopBots = subscribeToBotChanges(verify)
    const stopGroups = subscribeToBotGroupChanges(verify)
    return () => {
      stopStore()
      stopBots()
      stopGroups()
    }
  }, [model, source, target])
  if (
    !snapshot ||
    !shallow(source.current, snapshot.view.scope) ||
    !inScope(model, source, target)
  ) {
    return null
  }
  function decide(action: 'confirm' | 'discard') {
    if (snapshot && source.getSnapshot() === snapshot && inScope(model, source, target)) {
      snapshot.proposal?.decide(action)
    } else {
      source.close()
    }
  }
  return { ...snapshot, decide }
}

export function ConversationHolding({
  proposal,
  decide,
  status,
  label,
  replacing
}: {
  proposal: PortfolioProposal
  decide: (action: 'confirm' | 'discard') => void
  status: RefObject<HTMLParagraphElement | null>
  label: string
  replacing: number
}) {
  const t = useTranslate()
  function bindReview(node: HTMLElement | null) {
    const pane = node?.closest<HTMLElement>('section[tabindex="-1"][aria-label]')
    if (!node || !pane) {
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229 ||
        !(
          event.target === pane ||
          event.target === status.current ||
          (event.target instanceof Node && node.contains(event.target))
        )
      ) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) {
        decide('discard')
      }
    }
    pane.addEventListener('keydown', onKeyDown)
    return () => pane.removeEventListener('keydown', onKeyDown)
  }
  const { statement } = proposal
  const [row] = statement.holdings
  const observed = new Date(Math.floor(statement.observedUs / 1000))
    .toISOString()
    .replace('Z', `${String(statement.observedUs % 1000).padStart(3, '0')}Z`)
  return (
    <section
      ref={bindReview}
      className="grid min-w-0 grid-cols-1 gap-3 rounded-lg border p-3 wrap-anywhere"
    >
      <header>
        <h2 className="font-semibold">{t('investment.holdingReview', 'Review current holding')}</h2>
        <p className="text-xs text-muted-foreground">
          {t('investment.paperMode', 'Paper mode')} · <bdi>{label}</bdi>
        </p>
      </header>
      <blockquote
        className="scrollbar-sleek max-h-32 overflow-y-auto whitespace-pre-wrap border-l-2 pl-3"
        tabIndex={0}
      >
        <bdi>{statement.text}</bdi>
      </blockquote>
      <div className="space-y-1">
        <h3 className="font-medium">
          <bdi>{row.name}</bdi>
        </h3>
        <p>
          <bdi>{row.market ?? t('investment.unknownMarket', 'Market unspecified')}</bdi> ·{' '}
          {row.currency ?? t('investment.unknownCurrency', 'Currency unspecified')}
        </p>
        <p>
          {row.isCash === true
            ? t('investment.cashBalance', 'Cash balance')
            : row.isCash === false
              ? t('investment.nonCashQuantity', 'Non-cash quantity')
              : t('investment.quantity', 'Quantity')}{' '}
          ·{' '}
          <bdi dir="ltr" className="tabular-nums">
            {row.quantity.value}
          </bdi>{' '}
          <bdi>{row.unit}</bdi>
        </p>
        <p className="text-xs text-muted-foreground">
          {t('investment.asOf', 'As of {{time}}', { time: observed })}
        </p>
      </div>
      <p className="text-settings-detail text-muted-foreground">
        {replacing < 0
          ? t('investment.holdingAdd', 'Add a new row in this window.')
          : t('investment.holdingReplace', 'Replace row {{number}} in this window.', {
              number: replacing + 1
            })}{' '}
        {t(
          'investment.holdingLimits',
          'No valuation or unrealized P&L was supplied. Other rows stay unchanged. Nothing is sent to chat.'
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={() => decide('confirm')}>
          {t('investment.holdingConfirm', 'Confirm holding')}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => decide('discard')}>
          {t('investment.holdingDiscard', 'Discard')}
        </Button>
      </div>
    </section>
  )
}
