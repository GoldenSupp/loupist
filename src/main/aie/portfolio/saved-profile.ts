import { watchlistScope } from '../investment-storage'
import { join } from 'node:path'
import type { BrowserWindow } from 'electron'
import { validFieldLabel, type PortfolioTarget } from '../../../shared/portfolio/desktop'
import { id } from '../../../shared/rpc-contract/aie-execution-params'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { getCanonicalUserDataPath } from '../../persistence/loading-store/user-data-path'
import {
  getPublishedHostDescriptor,
  readStoreInstallationId
} from '../../runtime/hosts/platform-probe/host-descriptor'
import { mainProcessState as state } from '../../startup/main-process-state'
import { isHostShuttingDown } from '../../startup/quit/host-shutdown-state'
import { requireThat } from '../contract'
import { runSaved } from './saved-store'
import type { createDesktopPortfolio } from './desktop-portfolio'
import { publicReferences } from './saved-reference'
import { digest, type SavedOperation } from './saved-book'

type Bind = ReturnType<typeof createDesktopPortfolio>['bindOwner']
type Services = Parameters<typeof createDesktopPortfolio>

export async function openSavedProfile(
  services: Services,
  bind: Bind,
  window: BrowserWindow,
  trusted: () => boolean,
  target: PortfolioTarget,
  signal: AbortSignal,
  close: () => void
) {
  const [store, runtime, account] = services
  const { activeOrcaProfile: active, profileStateAdmission: admission } = state
  const host = getStructuredAgentSessionHost()
  requireThat(active && admission && host && !signal.aborted, 'denied')
  const { profile, profileDirectory: directory } = active
  const { sessionId, kind } = target
  const resolve = () =>
    kind === 'project'
      ? store.getProjects().find((p) => JSON.stringify(['project', p.id]) === target.owner)
      : store
          .getBots()
          .find(
            (b) =>
              b.id === target.owner &&
              b.hostId === 'local' &&
              !b.shareViewer &&
              !b.projectId &&
              b.chatSessionId === sessionId
          )
  const owner = resolve()
  requireThat(
    owner &&
      id.safeParse(profile.id).success &&
      id.safeParse(owner.id).success &&
      Number.isSafeInteger(profile.createdAt) &&
      Number.isSafeInteger(owner.createdAt) &&
      directory === join(getCanonicalUserDataPath(), 'profiles', profile.id),
    'denied'
  )
  const label = (value: NonNullable<typeof owner>) =>
    'displayName' in value ? value.displayName : value.name
  const name = label(owner)
  requireThat(validFieldLabel(name) && validFieldLabel(profile.name), 'denied')
  const created = owner.createdAt
  const runtimeId = runtime.getRuntimeId()
  const profileCreated = profile.createdAt
  let installation: string | undefined
  const currentFrame = () => {
    admission.assertActive()
    const auth = account.getAuthStatus()
    const matched = resolve()
    return (
      !signal.aborted &&
      trusted() &&
      !window.isDestroyed() &&
      !state.isQuitting &&
      !isHostShuttingDown() &&
      state.store === store &&
      state.core.orcaAccount === account &&
      state.core.runtime === runtime &&
      runtime.getRuntimeId() === runtimeId &&
      (!installation ||
        !runtimeId ||
        (getPublishedHostDescriptor(runtimeId)?.installationId ?? installation) === installation) &&
      profile.createdAt === profileCreated &&
      state.activeOrcaProfile === active &&
      state.profileStateAdmission === admission &&
      active.index.activeProfileId === profile.id &&
      active.profile === profile &&
      profile.kind === 'local' &&
      !profile.cloud &&
      auth.activeProfileId === profile.id &&
      !auth.cloud &&
      (auth.state === 'local' || auth.state === 'unconfigured') &&
      !auth.managedGate?.blocked &&
      !auth.credentialError &&
      store.getProfileStorageDirectory() === directory &&
      active.profileDirectory === directory &&
      !!matched &&
      matched.createdAt === created
    )
  }
  const route = bind(target, currentFrame, close)
  requireThat(route, 'denied')
  const cleanup = (stop: () => void) => {
    if (signal.aborted) {
      stop()
      throw new Error('denied')
    }
    signal.addEventListener('abort', stop, { once: true })
  }
  cleanup(route.close)
  cleanup(account.onSignOutStarted(close))
  requireThat(route.current(), 'denied')
  const { journal } = await host.conversation(sessionId)
  requireThat(route.current(), 'denied')
  const { epoch } = journal.cursor()
  cleanup(
    host.observeConversationPublications(sessionId, {
      next(event) {
        if (event.journal !== journal || event.cursor?.epoch !== epoch) {
          close()
        }
      },
      error: close
    })
  )
  const current = () => {
    try {
      if (route.current() && journal.cursor().epoch === epoch) {
        return true
      }
    } catch {
      // A retired journal cannot authorize delivery.
    }
    close()
    return false
  }
  installation = await readStoreInstallationId(runtimeId, getCanonicalUserDataPath())
  requireThat(installation && current(), 'denied')
  const scope = digest([
    'portfolio-v1',
    installation,
    profile.id,
    profile.createdAt,
    kind,
    owner.id,
    created
  ])
  const record = host.deps.store.getConversation(sessionId)
  requireThat(record && Number.isSafeInteger(record.createdAt), 'denied')
  const watchScope = watchlistScope(installation, profile, kind, owner)
  const references = publicReferences(directory, watchScope, signal, current)
  return {
    directory,
    get destination() {
      const live = resolve()
      requireThat(live && validFieldLabel(label(live)) && validFieldLabel(profile.name), 'denied')
      return {
        profile: `${profile.name} (${profile.id})`,
        owner: `${label(live)} (${owner.id})`
      }
    },
    listChoices: references.list,
    current,
    scope,
    async run(operation: SavedOperation) {
      requireThat(
        operation.scope === scope &&
          current() &&
          (await readStoreInstallationId(runtimeId, getCanonicalUserDataPath())) === installation &&
          current(),
        'denied'
      )
      const next = operation.commit?.next
      const selected = next?.rows.flatMap((row) => (row.reference ? [row.reference] : [])) ?? []
      const guard = selected.length ? await references.verify(selected) : undefined
      const book = await runSaved(directory, operation, current, signal, guard)
      requireThat(book.scope === scope && current(), 'denied')
      return book
    }
  }
}
