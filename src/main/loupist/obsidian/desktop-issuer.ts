import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { waitForPromiseWithSignal } from '../../../shared/concurrency/abort-signal-reason'
import {
  noteRead,
  noteSearch,
  type NotesCommand,
  type NotesResult
} from '../../../shared/loupist-obsidian'
import { desktopLaunchFor, type DesktopLaunch } from './desktop-launch'
import { watchDesktopSession, type DesktopOwner } from './desktop-session'
import type { ObsidianLaunchAuthority } from './session-owner'
import { isNote, requireVault, type VaultRoute } from './vault'

// The desktop peer has no host-list entry. Only this module owns the linked transport pair.
const issuer = new WeakMap<ObsidianLaunchAuthority, () => boolean>()
export function desktopOwnerCheck(owner: ObsidianLaunchAuthority) {
  return issuer.get(owner)
}

export async function openLocalNotes(
  launch: DesktopLaunch,
  owner: DesktopOwner,
  cancelled: AbortSignal
) {
  const { record, offer, spawnToken, context } = launch
  const { sessionId } = record
  const session = watchDesktopSession(launch, owner, cancelled)
  const { signal, close } = session
  function current() {
    if (session.current() && desktopLaunchFor(offer.hostNames) === launch) {
      return true
    }
    close()
    return false
  }
  async function fresh() {
    try {
      if (
        current() &&
        (await waitForPromiseWithSignal(owner.verifyProfile(), signal)) &&
        current()
      ) {
        return true
      }
    } catch {
      // An unreadable or replaced profile permanently retires this grant.
    }
    close()
    return false
  }
  async function guarded<T>(task: Promise<T>) {
    const value = await waitForPromiseWithSignal(task, signal)
    requireVault(await fresh())
    return value
  }
  try {
    requireVault(await fresh())
    const { authorizeObsidianFolder, bindObsidianSession } = await guarded(import('./session'))
    requireVault(current())
    const folder = await guarded(authorizeObsidianFolder(owner.store, session.directory))
    requireVault((await guarded(owner.approve(session.details, signal))) === true)
    requireVault(
      (await guarded(authorizeObsidianFolder(owner.store, session.directory))).identity ===
        folder.identity
    )
    const grant = randomUUID()
    const route = Object.freeze({
      ...folder,
      kind: 'local' as const,
      folder: '',
      allowCreate: false,
      signal,
      id: randomUUID(),
      source: randomUUID(),
      label: basename(folder.directory)
    })
    const name = 'loupist-local-notes'
    const server = new McpServer({ name, version: '1' })
    const client = new Client({ name: 'loupist-desktop', version: '1' })
    const [local, remote] = InMemoryTransport.createLinkedPair()
    let connected = false
    const verified = () =>
      current() &&
      !offer.hostNames.size &&
      !offer.servers.length &&
      (!connected || (server.server.transport === remote && client.transport === local))
    const sameRoute = (candidate: VaultRoute) =>
      candidate.kind === 'local' &&
      candidate.id === route.id &&
      candidate.source === route.source &&
      candidate.identity === folder.identity &&
      candidate.directory === folder.directory &&
      !candidate.signal.aborted
    client.onclose = close
    server.server.onclose = close
    signal.addEventListener(
      'abort',
      () => {
        // Let the synchronous withdrawal remove the SDK registration before unlinking the pair.
        queueMicrotask(() => {
          void Promise.allSettled([client.close(), server.close()])
        })
      },
      { once: true }
    )
    const status = await guarded(
      bindObsidianSession(context, record, {
        spawnToken,
        offer,
        replaced: signal,
        stillDelivered: verified,
        names: new Set([name]),
        async resolveSessionObsidian(scope, delivered, binding) {
          if (
            !(await fresh()) ||
            !verified() ||
            binding.offer !== offer ||
            binding.spawnToken !== spawnToken ||
            binding.ended.aborted ||
            scope.sessionId !== sessionId ||
            delivered.length !== 1 ||
            delivered[0] !== name
          ) {
            return null
          }
          binding.ended.addEventListener('abort', close, { once: true })
          const authority: ObsidianLaunchAuthority = Object.freeze({
            scope,
            offer,
            spawnToken,
            name,
            server,
            store: owner.store,
            sessionEnded: signal,
            workspaceChanged: signal,
            instanceChanged: signal,
            current: () => (verified() ? [route] : null),
            onChange(listener: () => void) {
              signal.addEventListener('abort', listener, { once: true })
              return () => signal.removeEventListener('abort', listener)
            },
            confirm: async (candidate: VaultRoute) =>
              (await fresh()) && verified() && sameRoute(candidate)
          })
          issuer.set(authority, verified)
          return authority
        }
      })
    )
    requireVault(status === 'registered')
    await guarded(server.connect(remote))
    await guarded(client.connect(local))
    connected = true
    async function call(args: Record<string, unknown>): Promise<unknown> {
      requireVault((await fresh()) && verified())
      const result = await guarded(
        client.callTool({ name: 'loupist_obsidian', arguments: args }, undefined, { signal })
      )
      const first = Array.isArray(result.content) ? result.content[0] : undefined
      requireVault(verified() && !result.isError && first?.type === 'text')
      return JSON.parse(first.text)
    }
    const discovery = await call({ action: 'discover' })
    requireVault(
      discovery &&
        typeof discovery === 'object' &&
        'choices' in discovery &&
        Array.isArray(discovery.choices) &&
        discovery.choices.length === 1 &&
        discovery.choices[0].route === route.id &&
        discovery.choices[0].source === route.source &&
        discovery.choices[0].via === 'local' &&
        discovery.choices[0].access === 'read-only' &&
        discovery.choices[0].folder === '' &&
        discovery.choices[0].available === true
    )
    await call({ action: 'connect', route: route.id })
    requireVault(verified())
    let busy = false
    return {
      ready: { kind: 'ready' as const, grant, label: route.label },
      current: verified,
      fresh,
      close,
      signal,
      async request(
        command: Extract<NotesCommand, { action: 'search' | 'read' }>
      ): Promise<NotesResult | null> {
        if (command.grant !== grant || busy || !verified()) {
          return null
        }
        busy = true
        try {
          const matches = (item: { route: string; source: string; path: string }) =>
            item.route === route.id && item.source === route.source && isNote(item.path)
          if (command.action === 'read') {
            requireVault(isNote(command.name))
            const result = noteRead.parse(
              await call({
                action: 'read',
                route: route.id,
                name: command.name,
                line: command.line
              })
            )
            requireVault(
              matches(result.citation) && result.citation.path === command.name && verified()
            )
            return { kind: 'read', ...result }
          }
          const result = noteSearch.parse(
            await call({ action: 'search', route: route.id, query: command.query })
          )
          requireVault(result.hits.every(matches) && verified())
          return { kind: 'search', ...result }
        } catch {
          close()
          return null
        } finally {
          busy = false
        }
      }
    }
  } catch {
    close()
    return null
  }
}
