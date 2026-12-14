export type GraphDestination = {
  viewer: string
  kind: 'project' | 'bot'
  owner: string
  workspace: string
  instance?: string
  sessionId: string
  host: 'local'
  view: 'world' | 'lens'
}
