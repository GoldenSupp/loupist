import { app } from 'electron'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

export function configureDevProfileHome(profile: string): void {
  // Provider discovery can create config and history even without a signed-in account.
  const home = join(profile, 'home')
  mkdirSync(home, { recursive: true, mode: 0o700 })
  app.setPath('home', home)
  Object.assign(process.env, {
    HOME: home,
    USERPROFILE: home,
    APPDATA: join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: join(home, 'AppData', 'Local'),
    XDG_CONFIG_HOME: join(home, '.config'),
    XDG_DATA_HOME: join(home, '.local', 'share'),
    XDG_CACHE_HOME: join(home, '.cache'),
    XDG_STATE_HOME: join(home, '.local', 'state')
  })
  for (const key of Object.keys(process.env)) {
    if (
      /^(?:CODEX_|CLAUDE_|ANTHROPIC_|OPENAI_|GEMINI_|CURSOR_|GH_|GITHUB_|ORCA_RUNTIME_SOCKET$|SSH_AUTH_SOCK$|GIT_CONFIG_GLOBAL$|ZDOTDIR$)/i.test(
        key
      )
    ) {
      delete process.env[key]
    }
  }
}
