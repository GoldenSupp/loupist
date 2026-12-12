import { ipcRenderer } from 'electron'
import type { DesktopGraph, GraphCommand, GraphUpdate } from '../../shared/knowledge-graph'

let sequence = 0
function request(command: GraphCommand): Promise<unknown> {
  return ipcRenderer.invoke('knowledgeGraph:request', command)
}

export const knowledgeGraphApi: DesktopGraph = {
  subscribe(target, view, receive) {
    let id: string | undefined
    let closed = false
    let delivered = false
    function release(key: string) {
      void request({ action: 'close', id: key }).catch(() => {})
    }
    function close() {
      if (closed) {
        return
      }
      closed = true
      ipcRenderer.removeListener('knowledgeGraph:update', update)
      if (id) {
        release(id)
      }
    }
    function unavailable() {
      if (!closed) {
        close()
        receive(null)
      }
    }
    function update(_event: Electron.IpcRendererEvent, change: GraphUpdate) {
      if (closed || !id || change.id !== id) {
        return
      }
      if (!change.packet || delivered || change.sequence !== 1) {
        unavailable()
        return
      }
      delivered = true
      receive(change.packet)
    }
    async function open() {
      const key = await request({ action: 'prepare', target, view, sequence: ++sequence })
      if (typeof key !== 'string' || !key) {
        unavailable()
        return
      }
      if (closed) {
        release(key)
        return
      }
      id = key
      ipcRenderer.on('knowledgeGraph:update', update)
      if ((await request({ action: 'subscribe', id: key })) !== true) {
        unavailable()
      }
    }
    void open().catch(unavailable)
    return close
  }
}
