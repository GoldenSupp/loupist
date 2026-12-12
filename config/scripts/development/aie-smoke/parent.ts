import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import {
  bin,
  cache,
  checkCli,
  checkPrivateDirectory,
  checkStagedFile,
  cli,
  desktop,
  desktopEnv,
  electron,
  home,
  launcher,
  logs,
  profile,
  requireSmoke,
  shim,
  switches,
  temp,
  verifySmokeProcess
} from './contract'

verifySmokeProcess('parent', __filename)
checkStagedFile(electron, true)
checkStagedFile(desktop)
checkStagedFile(cli)
mkdirSync(home, { mode: 0o700 })
checkPrivateDirectory(home)
for (const path of [
  bin,
  cache,
  logs,
  temp,
  desktopEnv.XDG_DATA_HOME,
  desktopEnv.XDG_STATE_HOME,
  desktopEnv.XDG_RUNTIME_DIR
]) {
  mkdirSync(path, { recursive: true, mode: 0o700 })
  checkPrivateDirectory(path)
}
writeFileSync(shim, launcher, { flag: 'wx', mode: 0o700 })

async function smoke(): Promise<void> {
  checkCli()
  const args = [desktop, ...switches]
  const options = { cwd: home, env: desktopEnv, timeout: 30000, killSignal: 'SIGKILL' as const }
  const child = spawn(electron, args, { ...options, stdio: ['pipe', 'pipe', 'inherit'] })
  const exit = once(child, 'exit')
  try {
    const lines = createInterface({ input: child.stdout })
    const ready = await Promise.race([once(lines, 'line'), exit])
    requireSmoke(ready[0] === 'ready' && child.pid)
    checkCli()
    const result = spawnSync(shim, [], {
      ...options,
      encoding: 'utf8',
      env: { ...desktopEnv, ORCA_DEV_CLI_INVOCATION: '1', ORCA_CLI_COMMAND: shim }
    })
    requireSmoke(
      result.status === 0 && result.stdout === JSON.stringify({ profile, pid: child.pid })
    )
    requireSmoke(spawnSync(electron, args, options).status === 23)
  } finally {
    child.stdin.end()
  }
  requireSmoke((await exit)[0] === 0)
}

void smoke()
  .then(smoke)
  .then(() => {
    process.stdout.write(
      'AIE smoke passed fresh start, local CLI discovery, duplicate refusal and restart\n'
    )
  })
  .catch(() => {
    process.stderr.write('AIE smoke failed\n')
    process.exitCode = 1
  })
