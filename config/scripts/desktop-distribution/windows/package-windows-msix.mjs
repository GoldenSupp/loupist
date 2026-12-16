import { execFileSync } from 'node:child_process'
import { cpSync, lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { PE_MACHINE, readPeMachine } from '../../native-build/windows/windows-pe-machine.cjs'
import asar from '@electron/asar'
import { knowledgeDigest } from '../../native-build/build-knowledge.cjs'

const root = resolve(import.meta.dirname, '../../../..')

export function storeManifest(version) {
  const parts = version.split('.')
  if (
    parts.length !== 3 ||
    parts.every((part) => part === '0') ||
    parts.some((part) => !/^(0|[1-9][0-9]{0,4})$/.test(part) || Number(part) > 65535)
  ) {
    throw new Error('Expected a nonzero three-part release version with 16-bit components')
  }
  return readFileSync(join(import.meta.dirname, 'AppxManifest.xml'), 'utf8').replace(
    '{{version}}',
    `${version}.0`
  )
}

function packageStore() {
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const manifest = storeManifest(version)
  const dist = join(root, 'dist')
  const unpacked = join(dist, 'win-unpacked')
  const output = join(dist, `Loupist-${version}-x64-store.msix`)
  const temporary = mkdtempSync(join(dist, 'msix-'))
  const stage = join(temporary, 'app')
  try {
    cpSync(unpacked, stage, {
      recursive: true,
      force: false,
      errorOnExist: true,
      filter(path) {
        const stat = lstatSync(path)
        if (!stat.isDirectory() && !stat.isFile()) {
          throw new Error(`Unexpected link or device in Electron payload: ${path}`)
        }
        return true
      }
    })
    const resources = join(stage, 'resources')
    const addon = join(resources, 'loupist/knowledge.node')
    for (const path of [join(stage, 'Loupist.exe'), addon, join(resources, 'bin/loupist.exe')]) {
      if (readPeMachine(path) !== PE_MACHINE.x64) {
        throw new Error(`Expected x64 PE: ${path}`)
      }
    }
    const app = JSON.parse(asar.extractFile(join(resources, 'app.asar'), 'package.json'))
    if (app.version !== version || app.loupistKnowledgeSha256 !== knowledgeDigest(addon)) {
      throw new Error('Stale Electron payload')
    }
    for (const folder of ['app.asar.unpacked', 'node_modules']) {
      if (!lstatSync(join(resources, folder)).isDirectory()) {
        throw new Error(`Missing ${folder}`)
      }
    }
    cpSync(join(root, 'resources/build/msix'), join(stage, 'Assets'), { recursive: true })
    writeFileSync(join(stage, 'AppxManifest.xml'), manifest, { flag: 'wx' })
    execFileSync('MakeAppx.exe', ['pack', '/o', '/d', stage, '/p', output], { stdio: 'inherit' })
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  packageStore()
}
