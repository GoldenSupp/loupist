import { dialog, type BrowserWindow } from 'electron'
import type { KnowledgeFields } from '../../shared/portfolio/desktop'
import type { Identity } from './knowledge-boundary'

export function knowledgeConsent(
  window: BrowserWindow,
  check: () => void,
  scope: {
    ownerKind: Identity['ownerKind']
    name: string
    projectId: string
    profileId: string
    sessionId: string
  },
  labels: KnowledgeFields
) {
  const { ownerKind, name, projectId, profileId, sessionId } = scope
  const owner = ownerKind === 'project' ? 'All local workspaces of project' : 'Standalone bot'
  const detail = [
    `${owner} ${JSON.stringify(name)} (${projectId})`,
    `Profile ${profileId} · Chat ${sessionId}`,
    '',
    ...(labels.world ? [`World text field · ${JSON.stringify(labels.world)}`] : []),
    ...(labels.lens ? [`Lens text field · ${JSON.stringify(labels.lens)}`] : []),
    'No view, citations, chat content or external sources.'
  ].join('\n')
  async function ask(signal: AbortSignal, message: string, button: string, checkboxLabel?: string) {
    check()
    signal.throwIfAborted()
    const answer = await dialog.showMessageBox(window, {
      type: 'question',
      message,
      detail,
      buttons: ['Cancel', button],
      defaultId: 0,
      cancelId: 0,
      checkboxLabel,
      checkboxChecked: false,
      signal
    })
    signal.throwIfAborted()
    check()
    return answer
  }
  return {
    async permissions(signal: AbortSignal) {
      const { response, checkboxChecked: retain } = await ask(
        signal,
        'Allow this setup to access local knowledge for this scope?',
        'Allow access',
        'Keep these labels and the draft in this profile even if I decline publication'
      )
      const access = response === 1
      const draft =
        access &&
        retain &&
        (
          await ask(
            signal,
            'Save a private draft for review? Only a blank configuration can be set up here.',
            'Save draft'
          )
        ).response === 1
      return { access, retain, draft }
    },
    async approve(signal: AbortSignal) {
      return (
        (
          await ask(
            signal,
            'Publish revision 1? Only the listed fields will be added to the blank configuration.',
            'Publish'
          )
        ).response === 1
      )
    }
  }
}
