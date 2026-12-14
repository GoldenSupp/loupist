import { ChartParams, type ChartRequest } from '../../shared/rpc-contract/chart-params'
import type { ChartNotice } from '../../shared/chart'
import { registerChartControl } from './chart-control'
import { profileStorage } from '../loupist/storage/client'
import { resolveWatchOwner } from './watchlist-owner'
import { requireThat, key } from './contract'
import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { watchlistScope } from './investment-storage'
import { getTrustedUIRendererWebContents } from '../ipc/ui'
import { getCanonicalUserDataPath } from '../persistence/loading-store/user-data-path'
import { readStoreInstallationId } from '../runtime/hosts/platform-probe/host-descriptor'
import type { mainProcessState } from '../startup/main-process-state'

export function bindDesktopCharts(
  state: typeof mainProcessState,
  profileCurrent: () => boolean,
  trusted: (event: IpcMainInvokeEvent) => boolean
) {
  const { store, activeOrcaProfile: active } = state
  const { runtime } = state.core
  requireThat(store && active && runtime, 'Profile unavailable')
  const { profile, profileDirectory: directory } = active
  const charts = profileStorage(directory)
  const chart = async (
    request: ChartRequest,
    author: 'user' | 'agent',
    attached: () => boolean
  ) => {
    requireThat(profileCurrent() && attached(), 'Profile unavailable')
    const binding = await resolveWatchOwner(runtime, store, request.selector)
    const installation = await readStoreInstallationId(
      runtime.getRuntimeId(),
      getCanonicalUserDataPath()
    )
    requireThat(
      installation && profileCurrent() && attached() && binding.current(),
      'Workspace unavailable'
    )
    const scope = key(
      'chart',
      watchlistScope(installation, profile, 'project', binding.owner),
      binding.workspace
    )
    const current = () => profileCurrent() && attached() && binding.current()
    const result = await charts.chart(scope, request, author, current)
    requireThat(current(), 'Workspace unavailable')
    const { command } = request
    if (result.state && command.action !== 'read-selection') {
      const { cursor, objectRef } = result.state
      const notice: ChartNotice = {
        workspace: binding.workspace,
        cursor,
        objectRef,
        ...(command.action === 'open' && author === 'agent'
          ? { reveal: { sessionId: command.sessionId, revision: command.revision } }
          : {})
      }
      getTrustedUIRendererWebContents()?.send('assets:chartChanged', notice)
    }
    return result
  }
  const removeCharts = registerChartControl((request) => chart(request, 'agent', () => true))
  ipcMain.handle('assets:chart', (event, input: unknown) => {
    requireThat(trusted(event), 'Untrusted renderer')
    return chart(ChartParams.parse(input), 'user', () => trusted(event))
  })

  return () => {
    removeCharts()
    ipcMain.removeHandler('assets:chart')
  }
}
