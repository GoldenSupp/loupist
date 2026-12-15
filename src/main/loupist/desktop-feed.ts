import { randomUUID } from 'node:crypto'
import { dialog, type BrowserWindow } from 'electron'
import { requireThat } from '../aie/contract'
import type { Access } from './workspace-access'
import type { StorageClient } from './storage/client'
import { portfolio } from './portfolio/books'
import { pinScript, supervise, verifyScript } from './portfolio/feed'

export function desktopFeed(
  access: Access,
  signal: AbortSignal,
  storage: StorageClient,
  bookChange: (receipt: { cursor: number; requestId: string }) => void,
  changed: (domain: 'portfolio') => void,
  focused: () => BrowserWindow
) {
  const { workspace, project } = access
  let feed: AbortController | undefined
  let error: string | undefined
  function stop() {
    feed?.abort()
    feed = undefined
    changed('portfolio')
  }
  async function start() {
    requireThat(!feed, 'already_running')
    const window = focused()
    const file = await dialog.showOpenDialog(window, {
      properties: ['openFile'],
      filters: [{ name: 'Self-contained Node script', extensions: ['js', 'mjs'] }]
    })
    if (file.canceled) {
      return
    }
    const pin = await pinScript(file.filePaths[0], access.cwd)
    const ok = await dialog.showMessageBox(focused(), {
      type: 'warning',
      buttons: ['Cancel', 'Run preview'],
      defaultId: 0,
      cancelId: 0,
      message: 'Run this local script once to preview its first frame?',
      detail: [
        pin.script,
        pin.digest,
        pin.interpreter,
        pin.cwd,
        'Runs local code with network access. Only run code you trust. No portfolio changes are approved yet.'
      ].join('\n')
    })
    if (!ok.response) {
      return
    }
    requireThat(!feed && access.current() && !signal.aborted, 'denied')
    const controller = new AbortController()
    feed = controller
    error = undefined
    const live = AbortSignal.any([controller.signal, signal, AbortSignal.timeout(3600000)])
    const valid = () => !live.aborted && feed === controller && access.current()
    let rule: { book: string; stream: string } | undefined
    void supervise(pin, live, async (frame) => {
      requireThat(valid(), 'denied')
      if (!rule) {
        const accepted = await dialog.showMessageBox(focused(), {
          type: 'warning',
          buttons: ['Cancel', 'Allow upserts for one hour'],
          defaultId: 0,
          cancelId: 0,
          signal: live,
          message: 'Allow automatic updates from this running script?',
          detail: [
            workspace,
            pin.script,
            pin.digest,
            `Book ${frame.book} · Stream ${frame.stream}`,
            'Only consecutive delta upserts can commit automatically. Snapshots and removals pause for review. Stop in Portfolio.',
            'Automatic changes include valuations, cost basis, cash classification and event times up to five minutes ahead.',
            JSON.stringify(frame).length <= 2000
              ? JSON.stringify(frame)
              : 'Frame exceeds the preview limit. Review the complete snapshot in Portfolio.'
          ].join('\n')
        })
        if (!accepted.response) {
          return false
        }
        await verifyScript(pin)
        rule = { book: frame.book, stream: frame.stream }
      }
      requireThat(valid() && frame.book === rule.book && frame.stream === rule.stream, 'denied')
      const result = await portfolio(
        storage,
        project,
        { selector: `id:${workspace}`, action: 'stream', requestId: randomUUID(), frame },
        { signal: live, current: valid, workspace: access.scope, feed: rule },
        bookChange
      )
      return 'status' in result && result.status === 'committed'
    })
      .catch(() => {
        if (valid()) {
          error = 'Sync stopped. Check the pinned script, Node permissions and frame sequence.'
        }
      })
      .finally(() => {
        if (feed === controller) {
          stop()
        }
      })
    changed('portfolio')
  }
  return {
    start,
    stop,
    get running() {
      return !!feed
    },
    get error() {
      return error
    }
  }
}
