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
import { profileReceipts } from '../receipt-client'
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
  const destination = { profile: `${profile.name} (${profile.id})`, owner: `${name} (${owner.id})` }
  const created = owner.createdAt
  const runtimeId = runtime.getRuntimeId()
  const profileCreated = profile.createdAt
  const profileName = profile.name
  let installation: string | undefined
  const currentFrame = () => {
    admission.assertActive()
    const auth = account.getAuthStatus()
    const matched = resolve()
    return (
      !signal.aborted &&
      trusted() &&
      !window.isDestroyed() &&
      window.isFocused() &&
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
      profile.name === profileName &&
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
      matched.createdAt === created &&
      label(matched) === name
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
  window.once('blur', close)
  cleanup(() => window.off('blur', close))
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
  const watchScope = digest([
    'desktop-watchlist',
    installation,
    profile.id,
    profile.createdAt,
    kind,
    owner.id,
    created,
    record.location.workspaceId,
    target.instance,
    sessionId,
    record.createdAt,
    epoch
  ])
  const references = publicReferences(directory, watchScope, signal, current)
  const client = profileReceipts(directory)
  return {
    directory,
    destination,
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
      const reference = next?.rows.find((row) => row.revision === next.revision)?.reference
      const write = () => client.saved(operation, signal, current)
      const book = reference ? await references.verify(reference, write) : await write()
      requireThat(book.scope === scope && current(), 'denied')
      return book
    }
  }
}
