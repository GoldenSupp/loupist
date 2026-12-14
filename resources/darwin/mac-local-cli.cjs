const { lstatSync, realpathSync, readFileSync } = require('node:fs')
const { userInfo } = require('node:os')
const { join } = require('node:path')
const { homedir, uid } = userInfo()
const background = process.env.ORCA_BACKGROUND_LAUNCH === '1'
const support = 'Library/Application Support'
const home = join(homedir, support, background ? 'loupist-local-qa' : 'loupist-local')
const profile = join(home, support, 'loupist-desktop')
const marker = join(home, '.loupist-local')

function owned(path, directory = true) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  return (
    stat &&
    stat.uid === uid &&
    (directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1) &&
    (stat.mode & 0o777) === (directory ? 0o700 : 0o600) &&
    realpathSync(path) === path
  )
}

if (
  !owned(home) ||
  !owned(profile) ||
  !owned(marker, false) ||
  readFileSync(marker, 'utf8') !== JSON.stringify(['ai.loupist.aie.local', uid, background])
) {
  process.stderr.write('Open Loupist first to initialize the local profile.\n')
  process.exit(1)
}

delete process.env.ORCA_RUNTIME_SOCKET
delete process.env.ORCA_DEV_CLI_INVOCATION
delete process.env.ORCA_APP_EXECUTABLE_NEEDS_APP_ROOT
delete process.env.ORCA_ENVIRONMENT
delete process.env.LOUPIST_AIE_CLI_ELECTRON_EXECUTABLE
Object.assign(process.env, {
  HOME: home,
  USERPROFILE: home,
  ORCA_USER_DATA_PATH: profile,
  LOUPIST_AIE_USER_DATA_PATH: profile
})
