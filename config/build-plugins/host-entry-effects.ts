import { basename } from 'node:path'
import type { Plugin } from 'vite'

const effects = [
  '../startup/aie-launch-check',
  '../memory/host-malloc-tunables-claim',
  '../ipc/pty/host-env/inherited-orca-identity-claim'
]
const effectFiles = effects.map((source) => `/src/main/${source.slice(3)}.ts`)

// Each side-effect import must stay in its own entry. Desktop ready also loads shared daemon code.
export const hostEffects: Plugin = {
  name: 'loupist-host-entry-effects',
  enforce: 'pre',
  resolveId(source, importer) {
    if (importer && effects.includes(source)) {
      return this.resolve(`${source}.ts?host-entry=${basename(importer)}`, importer, {
        skipSelf: true
      })
    }
    return null
  },
  generateBundle(_, bundle) {
    for (const chunk of Object.values(bundle)) {
      if (chunk.type !== 'chunk') {
        continue
      }
      for (const id of chunk.moduleIds) {
        const [file, owner] = id.replaceAll('\\', '/').split('?host-entry=')
        if (
          effectFiles.some((suffix) => file.endsWith(suffix)) &&
          (!chunk.isEntry || !chunk.facadeModuleId || owner !== basename(chunk.facadeModuleId))
        ) {
          throw new Error(`Host entry side effect escaped into ${chunk.fileName}`)
        }
      }
    }
  }
}
