import { runInNewContext } from 'node:vm'
import { expect, it } from 'vitest'
import { createMainCjsEntryShimPlugin } from '../../../build-plugins/main-cjs-entry-shim'

it('refuses both generated desktop entries after dropping identity and before requiring anything', () => {
  const bundle = { 'index.js': { type: 'chunk', code: "require('./runtime')" } }
  createMainCjsEntryShimPlugin().generateBundle.call(
    {
      emitFile({ fileName, source }) {
        bundle[fileName] = { code: source }
      }
    },
    {},
    bundle
  )
  for (const file of ['index.js', 'main-runtime.js']) {
    const env = {
      ORCA_PAIRING_CODE: 'inherited',
      ORCA_STARTUP_DIAGNOSTICS: '1',
      ORCA_STARTUP_DIAGNOSTICS_FILE: 'diagnostics',
      ORCA_BOOTSTRAP_FATAL_LOG: 'fatal'
    }
    const loads = []
    let exit
    runInNewContext(bundle[file].code, {
      require(key) {
        loads.push(key)
      },
      process: {
        env,
        stderr: { write() {} },
        exit(code) {
          exit = code
        }
      }
    })
    expect(env.ORCA_PAIRING_CODE).toBeUndefined()
    expect(exit).toBe(1)
    expect(loads).toEqual([])
  }
})
