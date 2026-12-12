import { assertDesktopGraphAdmission } from '../aie/desktop-knowledge'
import { subscribeDesktopGraph } from '../aie/desktop-knowledge-graph'
import { desktopKnowledgeSignal } from '../aie/desktop-knowledge-lifetime'
import { createGraphChannel } from './knowledge-graph'

type Options = Parameters<typeof createGraphChannel>

export function connectGraph(bind: Options[0], trusted: Options[1], send: Options[2]) {
  return createGraphChannel(
    bind,
    trusted,
    send,
    subscribeDesktopGraph,
    desktopKnowledgeSignal,
    assertDesktopGraphAdmission
  )
}
