import { runInNewContext } from 'node:vm'
import { buildSync } from 'esbuild'
import { expect, it } from 'vitest'
import { ELECTRON_REQUIRE_RE } from '../../../build-plugins/built-main-entry-isolation'
import { createMainCjsEntryShimPlugin } from '../../../build-plugins/main-cjs-entry-shim'
import { createMainEntryPostBanner } from '../../../build-plugins/main-entry-post-banner'

it('refuses the shared Node entry without Electron even in the local Mac build', () => {
  const { outputFiles } = buildSync({
    entryPoints: ['src/main/startup/aie-launch-check.ts'],
    bundle: true,
    platform: 'node',
    packages: 'external',
    define: { LOUPIST_MAC_LOCAL: 'true' },
    write: false
  })
  const guard = outputFiles[0].text
  expect(guard).not.toMatch(ELECTRON_REQUIRE_RE)
  expect(() => runInNewContext(guard)).toThrow(/native launch is unavailable/)
})

it('reports usage for empty daemon argv and refuses before loading any daemon code', () => {
  const banner = createMainEntryPostBanner({ fileName: 'daemon-entry.js' })
  for (const args of [[], ['--socket', 'socket', '--token', 'token']]) {
    let stderr = ''
    let exit
    const env = { ORCA_PAIRING_CODE: 'inherited' }
    runInNewContext(banner, {
      process: {
        env,
        argv: ['node', 'daemon-entry.js', ...args],
        stderr: {
          write(text) {
            stderr += text
          }
        },
        exit(code) {
          exit = code
        }
      }
    })
    expect(env.ORCA_PAIRING_CODE).toBeUndefined()
    expect(exit).toBe(1)
    expect(stderr).toContain('native launch is unavailable')
    expect(stderr.includes('Usage: daemon-entry')).toBe(args.length === 0)
  }
})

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
