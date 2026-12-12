import { lstatSync } from 'node:fs'
import {
  getDefaultUserDataPath,
  tryReadMetadata
} from '../../../../src/cli/runtime/profile/metadata'
import { getRuntimeMetadataPath } from '../../../../src/shared/remote-runtime/bootstrap/runtime-bootstrap'
import { checkCli, profile, requireSmoke, verifySmokeProcess } from './contract'

verifySmokeProcess('cli', __filename)
checkCli()
const path = getDefaultUserDataPath()
requireSmoke(path === profile)
const stat = lstatSync(getRuntimeMetadataPath(path))
requireSmoke(
  stat.isFile() && stat.nlink === 1 && stat.uid === process.getuid?.() && stat.size < 1024
)
const metadata = tryReadMetadata(path)
requireSmoke(
  metadata &&
    metadata.runtimeId === 'aie-smoke' &&
    metadata.authToken === null &&
    Array.isArray(metadata.transports) &&
    metadata.transports.length === 0
)
process.stdout.write(JSON.stringify({ profile: path, pid: metadata.pid }))
