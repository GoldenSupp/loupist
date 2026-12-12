import type * as manifest from './orcad-artifacts'

// Keep the Node build manifest standalone and its full slot inventory out of worker loaders.
export const ORCAD_WINDOWS_PROCESS_TREE_FILENAME: typeof manifest.ORCAD_WINDOWS_PROCESS_TREE_FILENAME =
  'windows-process-tree.node'
export const ORCAD_WINDOWS_REGISTRY_FILENAME: typeof manifest.ORCAD_WINDOWS_REGISTRY_FILENAME =
  'windows-registry.node'
export const ORCAD_WINDOWS_SECURITY_FILENAME: typeof manifest.ORCAD_WINDOWS_SECURITY_FILENAME =
  'windows-security.node'
