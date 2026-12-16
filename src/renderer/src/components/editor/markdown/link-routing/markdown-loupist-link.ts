import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import type { HttpLinkSourceOwner } from '@/lib/browser/navigation/http-link-routing'
import { parseLoupistObjectLink } from '../../../../../../shared/loupist/object-link'

function unavailable() {
  toast.warning(
    translate('investment.wiki.linkError', 'This link is unavailable in this workspace.')
  )
}

export function handleMarkdownLoupistLink(
  href: string,
  fileId: string | null | undefined,
  worktreeId: string | null,
  owner: HttpLinkSourceOwner
): boolean {
  if (!href.startsWith('loupist:')) {
    return false
  }
  if (!fileId || !worktreeId || owner.kind === 'unknown' || !parseLoupistObjectLink(href)) {
    unavailable()
    return true
  }
  void import('../../../investment/open-chat-object')
    .then(({ openEditorObject }) => {
      if (
        !openEditorObject(
          href,
          fileId,
          worktreeId,
          owner.kind === 'runtime' ? owner.runtimeEnvironmentId : null,
          owner.kind === 'ssh' ? owner.connectionId : undefined
        )
      ) {
        unavailable()
      }
    })
    .catch(unavailable)
  return true
}
