import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { formatBotConnectors } from '../../../../shared/bots/bot-connectors-view'
import { ConnectorCloud } from '../../../connector-cloud/connector-cloud'
import { hostNeedsConnector } from '../../../connector-cloud/connector-connection-need'
import type { ConnectorMachine } from '../../../connector-cloud/connector-machine'
import type { RpcContext } from '../core'
import { BOT_CONNECTORS_METHOD } from './bots-connectors'

vi.mock('node:os', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  hostname: () => 'm4-air'
}))
const gh = vi.hoisted((): { error: Error } => ({
  error: Object.assign(new Error('Command failed: gh auth token'), {
    stderr: 'no oauth token found for github.com\n',
    code: 1
  })
}))
vi.mock('../../../git/command-runner/hosted-cli/gh-exec-file', () => ({
  ghExecFileAsync: async () => {
    throw gh.error
  }
}))
vi.mock('../../../native-chat/agent-session-wire/host/structured-agent-session-registry', () => ({
  getStructuredAgentSessionHost: () => ({
    deps: { store: { getConversation: () => ({ location: { workspaceId: 'folder:ada' } }) } }
  })
}))
vi.mock('../../../google/google-connect-slot', () => ({ resolveGoogleConnect: async () => null }))

async function connectorsView(
  servesWithoutWindow: boolean,
  account: string | null = 'owner',
  linked = true
) {
  const bots = [
    { name: 'Ada', folderWorkspaceId: 'ada', slack: null, linear: null, github: linked ? {} : null }
  ]
  const userDataPath = mkdtempSync(join(tmpdir(), 'orca-bot-connectors-'))
  onTestFinished(() => rmSync(userDataPath, { recursive: true, force: true }))
  const machine = {
    wantsConnection: () => hostNeedsConnector(bots, []),
    onHelloInputsChanged: () => {},
    seam: () => null
  }
  const cloud = new ConnectorCloud({
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: with no seam, reconciliation cannot start the poll client.
    machine: machine as unknown as ConnectorMachine,
    userDataPath,
    origin: 'https://example.test',
    account: () => account,
    isFenced: () => false,
    mintFor: () => {
      throw new Error('The workspace note should not require a cloud request')
    }
  })
  cloud.connect()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the method reads only these runtime members.
  const context = {
    caller: { kind: 'desktop' },
    runtime: {
      bots: { assertEnabled: () => {}, enabled: () => true, list: () => bots },
      getConnectorCloud: () => cloud,
      lookAround: { botOfTidyUp: () => null, botOfLook: () => null },
      linearStatus: async () => ({ connected: true }),
      servesWithoutWindow: () => servesWithoutWindow
    }
  } as unknown as RpcContext
  return BOT_CONNECTORS_METHOD.handler({ callerSessionId: 'chat-1' }, context)
}

async function gitHubLine(servesWithoutWindow: boolean): Promise<string | undefined> {
  return formatBotConnectors(await connectorsView(servesWithoutWindow)).split('\n')[0]
}

afterEach(() => {
  vi.useRealTimers()
})

describe('loupist bot connectors', () => {
  it('keeps signed-out, unlinked and disconnected workspace results distinct', async () => {
    const views = [
      await connectorsView(false, null, false),
      await connectorsView(false, 'owner', false),
      await connectorsView(false, 'owner', true)
    ]
    for (const view of views) {
      expect(view.workspaces).toEqual([])
      expect(view.workspacesNote).toBeTruthy()
    }
    expect(new Set(views.map((view) => view.workspacesNote)).size).toBe(3)
  })

  it('names the computer gh is signed out on, unless it is the one with Loupist open', async () => {
    expect(await gitHubLine(true)).toBe(
      'GitHub: `gh`, as your owner. gh is signed out on m4-air. Ask your owner to run `gh auth login` on m4-air.'
    )
    expect(await gitHubLine(false)).toBe(
      'GitHub: `gh`, as your owner. gh is signed out on this computer. Ask your owner to run `gh auth login` here.'
    )
  })

  it("doesn't call gh signed out when its read timed out", async () => {
    vi.useFakeTimers()
    vi.advanceTimersByTime(60_000)
    gh.error = Object.assign(new Error('Command failed: gh auth token'), {
      killed: true,
      signal: 'SIGTERM',
      stderr: ''
    })
    expect(await gitHubLine(false)).toBe(
      "GitHub: `gh`, as your owner. Loupist couldn't read gh's sign-in on this computer; `gh auth status` shows it."
    )
  })
})
