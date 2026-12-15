import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect } from 'vitest'
import { removeServeServiceUnit } from '../../shared/remote-runtime/serve-supervisor/serve-service-unit-removal'

test('neither an Orca service nor a renamed unit running Orca can be stopped or deleted', async () => {
  const root = mkdtempSync(join(tmpdir(), 'loupist-service-'))
  try {
    for (const name of [
      'orca-serve.service',
      'orca-serve-12345678.service',
      'loupist-serve.service'
    ]) {
      const unitPath = join(root, name)
      const body =
        '[Service]\nExecStart=/usr/bin/orca serve --supervise --no-pairing\nEnvironment=LOUPIST_AIE_USER_DATA_PATH=/tmp/fixture\n'
      writeFileSync(unitPath, body)
      expect(
        await removeServeServiceUnit(
          { name, manager: 'systemd', unitPath },
          async () => {
            throw new Error('touched manager')
          },
          0
        )
      ).toBe(false)
      expect(readFileSync(unitPath, 'utf8')).toBe(body)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
