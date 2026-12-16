import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import { getProjectHostIds } from '../../shared/project/catalog/project-compatibility-host-merge'
import type { Project } from '../../shared/project/project-types'
import type { Repo } from '../../shared/repository/repo-types'
import type { ProjectRuntimeContextStore } from '../runtime/project-context/project-runtime-context-resolver'

export type BotProjectStore = Partial<ProjectRuntimeContextStore> & {
  getRepos?: () => readonly Repo[]
}

// Each runtime owns its local bots. As in the picker, a project with no host registrations is local.
export function findBoundBotProject(
  projectId: string | undefined,
  store: BotProjectStore | undefined
): Project | null {
  if (!projectId || !store?.getProjects) {
    return null
  }
  const project = store.getProjects().find((entry) => entry.id === projectId)
  if (!project) {
    return null
  }
  const repos =
    store.getRepos?.() ?? project.sourceRepoIds.flatMap((id) => store.getRepo?.(id) ?? [])
  const hosts = getProjectHostIds(project, store.getProjectHostSetups?.() ?? [], repos)
  return hosts.has(LOCAL_EXECUTION_HOST_ID) ? project : null
}

export function assertBotProjectAvailable(
  projectId: string | null | undefined,
  store: BotProjectStore
): void {
  if (projectId && !findBoundBotProject(projectId, store)) {
    throw new Error(
      'This project is unavailable on the bot’s host. Choose another project or leave it unlinked.'
    )
  }
}
