import { toast } from 'sonner'
import {
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'

export function ProjectFolderMenu({ groupId }: { groupId: string }) {
  const t = useTranslate()
  const repos = useAppStore((s) => s.repos)
  const projects = useAppStore((s) => s.projects)
  const setups = useAppStore((s) => s.projectHostSetups)
  const choices = setups.flatMap((setup) => {
    if (
      setup.hostId !== 'local' ||
      setup.setupState !== 'ready' ||
      setup.connectionId ||
      setup.runtimeOwnerEnvironmentId ||
      setups.some((s) => s !== setup && s.hostId === 'local' && s.projectId === setup.projectId)
    ) {
      return []
    }
    const repo = repos.find(
      (r) =>
        r.id === setup.repoId &&
        r.projectGroupId === groupId &&
        !r.connectionId &&
        (r.executionHostId ?? 'local') === 'local' &&
        !r.orcadRetained &&
        r.path === setup.path
    )
    const project = projects.find(
      (p) => p.id === setup.projectId && p.sourceRepoIds.includes(setup.repoId)
    )
    return repo && project
      ? [{ setupId: setup.id, projectId: project.id, name: project.displayName, path: repo.path }]
      : []
  })
  if (!choices.length) {
    return null
  }
  async function create({ projectId, setupId, name }: (typeof choices)[number]) {
    try {
      const result = await window.api.folderWorkspaces.createForProject({
        projectGroupId: groupId,
        projectId,
        setupId
      })
      if (result === 'cancelled') {
        return
      }
      if (result === 'created') {
        await useAppStore
          .getState()
          .fetchFolderWorkspaces({ runtimeEnvironmentId: null, throwOnError: true })
        toast.success(
          t(
            'settings.projectGroup.investingWorkspaceCreated',
            'Created a local workspace for {{name}}. Open it and start a new chat.',
            { name }
          )
        )
        return
      }
    } catch {
      // A failed refresh can follow a durable create.
    }
    toast.error(
      t(
        'settings.projectGroup.investingWorkspaceUnavailable',
        'Workspace creation could not be confirmed. Check the workspace list before trying again.'
      )
    )
  }
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        {t('settings.projectGroup.newInvestingWorkspace', 'New investing workspace')}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        {choices.map((choice) => (
          <DropdownMenuItem key={choice.setupId} onSelect={() => void create(choice)}>
            <span className="min-w-0 max-w-72">
              <span className="block truncate">{choice.name}</span>
              <span className="block truncate text-xs text-muted-foreground" dir="auto">
                {choice.path}
              </span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}
