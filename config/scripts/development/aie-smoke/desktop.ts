import { app } from 'electron'
import { lstatSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { withholdSafeStorage } from '../../../../src/main/host/safe-storage-availability'
import { acquireSingleInstanceLock } from '../../../../src/main/startup/profile-startup/single-instance-lock'
import product from '../../../../src/shared/app-lifecycle/identity/aie-product.json'
import { aieProfilePathSync } from '../../../../src/shared/app-lifecycle/identity/aie-profile'
import { getRuntimeMetadataPath } from '../../../../src/shared/remote-runtime/bootstrap/runtime-bootstrap'
import { appData, home, logs, profile, requireSmoke, temp, verifySmokeProcess } from './contract'

function start(): void {
  verifySmokeProcess('desktop', __filename)
  requireSmoke(
    process.defaultApp &&
      !app.isPackaged &&
      !app.isReady() &&
      app.getPath('home') === home &&
      app.getPath('appData') === appData &&
      aieProfilePathSync(lstatSync, appData, 'dev', process.env.LOUPIST_AIE_USER_DATA_PATH) ===
        profile
  )
  withholdSafeStorage('Offline AIE smoke')
  app.setName(`${product.nativeName} Dev`)
  app.setPath('temp', temp)
  app.setPath('userData', profile)
  app.setPath('sessionData', profile)
  app.setPath('crashDumps', logs)
  app.setAppLogsPath(logs)
  requireSmoke(app.getPath('userData') === profile && app.getPath('sessionData') === profile)

  if (!acquireSingleInstanceLock(app, () => {})) {
    app.exit(23)
  } else {
    // A disposable tree never needs stale-lock recovery or process discovery.
    const lock = join(profile, product.profileLockFile)
    const metadata = getRuntimeMetadataPath(profile)
    const options = { flag: 'wx', mode: 0o600 }
    writeFileSync(lock, JSON.stringify({ pid: process.pid }), options)
    void app
      .whenReady()
      .then(() => {
        writeFileSync(
          metadata,
          JSON.stringify({
            runtimeId: 'aie-smoke',
            pid: process.pid,
            startedAt: Date.now(),
            transports: [],
            authToken: null
          }),
          options
        )
        process.stdin.once('end', () => {
          unlinkSync(metadata)
          unlinkSync(lock)
          app.exit(0)
        })
        process.stdin.resume()
        process.stdout.write('ready\n')
      })
      .catch(() => app.exit(1))
  }
}

try {
  start()
} catch {
  process.stderr.write('AIE smoke desktop refused\n')
  app.exit(1)
}
