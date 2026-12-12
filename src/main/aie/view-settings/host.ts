import { settingsOwner } from './owner'
import { watchAccess } from './access-deadline'
import { dialog, type BrowserWindow } from 'electron'
import { z } from 'zod'
import type { PortfolioTarget } from '../../../shared/portfolio/desktop'
import {
  registeredViews,
  settingsCommand,
  viewKeys,
  type SettingsResult,
  type ViewSelector
} from '../../../shared/portfolio/knowledge-settings'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { mainProcessState as state } from '../../startup/main-process-state'
import { isHostShuttingDown } from '../../startup/quit/host-shutdown-state'
import { changeSettings, readSettings, type SettingsOwner } from './store'

type Host = {
  store: NonNullable<typeof state.store>
  account: NonNullable<typeof state.core.orcaAccount>
  runtime: NonNullable<typeof state.core.runtime>
}
type Route = {
  target: PortfolioTarget
  signal: AbortSignal
  current(): boolean
  close(): void
}
type OpenSetup = {
  target: PortfolioTarget
  window: BrowserWindow
  owner: SettingsOwner
  signal: AbortSignal
  check(): void
}

const selector = lazyZodSchema(() =>
  z.strictObject({
    viewer: z.string().min(1).max(1024),
    owner: z.string().min(1).max(1024),
    kind: z.enum(['project', 'bot'])
  })
)
function ensure(ok: unknown): asserts ok {
  if (!ok) {
    throw new Error('Setup unavailable')
  }
}

function resolve({ store, account, runtime }: Host, scope: ViewSelector, target?: PortfolioTarget) {
  const active = state.activeOrcaProfile
  const admission = state.profileStateAdmission
  ensure(active && admission)
  const { profile, profileDirectory: directory } = active
  const profileId = profile.id
  const profileCreatedAt = profile.createdAt
  const { kind } = scope
  function row() {
    const current = settingsOwner(store, scope, target?.sessionId)
    ensure(current)
    return current
  }
  const item = row()
  const { id, createdAt } = item
  const name = 'displayName' in item ? item.displayName : item.name
  ensure(!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(name + id + profileId))
  const owner: SettingsOwner = {
    directory,
    profileId,
    profileCreatedAt,
    kind,
    id,
    createdAt,
    draftKey: target && JSON.stringify([target.workspace, target.instance, target.sessionId])
  }
  function check() {
    const auth = account.getAuthStatus()
    ensure(
      !isHostShuttingDown() &&
        !state.isQuitting &&
        state.store === store &&
        state.core.runtime === runtime &&
        state.core.orcaAccount === account &&
        state.activeOrcaProfile === active &&
        active?.profileDirectory === directory &&
        active.profile === profile &&
        profile.id === profileId &&
        profile.createdAt === profileCreatedAt &&
        profile.kind === 'local' &&
        active.index.activeProfileId === profileId &&
        directory === store.getProfileStorageDirectory() &&
        !auth.cloud &&
        !auth.managedGate?.blocked &&
        !auth.credentialError &&
        (auth.state === 'local' || auth.state === 'unconfigured') &&
        auth.activeProfileId === profileId &&
        scope.viewer === JSON.stringify([profileId, null, null, null]) &&
        admission &&
        state.profileStateAdmission === admission
    )
    admission.assertActive()
    const live = row()
    ensure(
      live.id === id &&
        live.createdAt === createdAt &&
        ('displayName' in live ? live.displayName : live.name) === name
    )
  }
  check()
  return { owner, name, check }
}

// Only the registration bits leave the host without a live, owned split.
export async function listViews(host: Host, value: unknown) {
  const { owner, check } = resolve(host, selector.parse(value))
  const views = registeredViews(await readSettings(owner))
  check()
  return views
}

let opened: OpenSetup | undefined
export function currentSetup(): OpenSetup | undefined {
  try {
    opened?.check()
    return opened
  } catch {
    return undefined
  }
}

export function openSettings(host: Host, route: Route, window: BrowserWindow) {
  const { target, signal } = route
  const { owner, name, check: admitted } = resolve(host, target, target)
  let renew: (() => void) | undefined
  function check() {
    signal.throwIfAborted()
    try {
      ensure(!window.isDestroyed() && route.current())
      admitted()
    } catch {
      route.close()
      throw new Error('Setup closed')
    }
    signal.throwIfAborted()
    renew?.()
  }
  check()
  renew = watchAccess(
    signal,
    () => {
      check()
      return true
    },
    route.close
  )
  const stop = host.account.onSignOutStarted(route.close)
  const form = Object.freeze({
    owner: Object.freeze(owner),
    target: Object.freeze({ ...target }),
    window,
    signal,
    check
  })
  signal.addEventListener(
    'abort',
    () => {
      if (opened === form) {
        opened = undefined
      }
      stop()
    },
    { once: true }
  )
  let pending = false
  async function run(value: unknown): Promise<SettingsResult> {
    check()
    ensure(!pending)
    const request = settingsCommand.parse(value)
    ensure(request.op === 'read' || opened === form)
    pending = true
    try {
      const before = await readSettings(owner)
      check()
      if (request.op === 'read') {
        opened = form
        return before
      }
      ensure(before.serial === request.base && window.isFocused())
      const action =
        request.op === 'discard'
          ? 'Discard this draft'
          : request.op === 'draft'
            ? 'Save this draft'
            : request.design.mode === 'off'
              ? 'Turn off all private views'
              : 'Apply these views'
      const detail = [
        `${owner.kind === 'project' ? 'Local project' : 'Standalone bot'} ${JSON.stringify(
          name
        )} (${owner.id})`,
        `Profile ${owner.profileId} · Chat ${target.sessionId}`,
        `Current revision ${before.revision}`,
        before.draftBy === 'agent' ? 'This chat has a pending agent proposal.' : '',
        ...(request.op === 'discard'
          ? []
          : viewKeys.map((key) => {
              const choice = request.design[key]
              return `${key} · ${choice.enabled ? 'on' : 'off'} · ${JSON.stringify(choice.label)}`
            })),
        request.op === 'save'
          ? 'Replaces view choices for this owner and clears this chat’s draft. Other private records are retained.'
          : 'Only the draft in this chat changes.',
        'No source permission, edit approval, processing, jobs or model calls.'
      ].join('\n')
      const result = await dialog.showMessageBox(window, {
        message: `${action}?`,
        detail,
        buttons: ['Cancel', action],
        defaultId: 0,
        cancelId: 0,
        type: 'question',
        signal
      })
      check()
      if (result.response !== 1) {
        return 'cancelled'
      }
      const next = await changeSettings(owner, request, check)
      check()
      return next
    } finally {
      pending = false
    }
  }
  return { run, check }
}
