import type { FolderWorkspace } from '../../../shared/folder-workspaces/folder-workspace-types'

// IPC and runtime RPC payloads cannot supply the native approval callback.
export const assignFolderProject = Symbol('assignFolderProject')

export type FolderProjectAssignment = (folder: FolderWorkspace) => {
  projectId: string
  localProjectBinding: string
}

export type StoredFolderCreateInput = {
  [assignFolderProject]?: FolderProjectAssignment
  projectGroupId: string
  name?: string
  folderPath?: string | null
  linkedTask?: FolderWorkspace['linkedTask']
  linkedItems?: FolderWorkspace['linkedItems']
  linkedTaskSourceContext?: FolderWorkspace['linkedTaskSourceContext']
  connectionId?: string | null
  creatorProvenance?: FolderWorkspace['creatorProvenance']
  createdWithAgent?: FolderWorkspace['createdWithAgent']
  pendingFirstAgentMessageRename?: boolean
}
