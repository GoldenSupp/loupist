import { deepStrictEqual } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { parseArgs } from 'node:util'

const root = path.resolve(import.meta.dirname, '../../../..')
function git(...args) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024
  }).trimEnd()
}

function commit(ref) {
  if (!ref || ref.startsWith('-')) {
    throw new Error('Specify a valid commit or ref.')
  }
  return git('rev-parse', '--verify', `${ref}^{commit}`)
}

function changedPaths(from, to) {
  return git('diff', '--name-only', '--no-renames', '-z', from, to, '--')
    .split('\0')
    .filter(Boolean)
}

function verify(base, upstream) {
  const head = commit('HEAD')
  if (git('merge-base', head, upstream) !== upstream) {
    deepStrictEqual(
      commit('MERGE_HEAD'),
      upstream,
      'The planned upstream commit is not being merged.'
    )
  }
  deepStrictEqual(git('ls-files', '-u'), '', 'Resolve and stage all conflicts first.')

  // A successful text merge can still change the product or restore publishing jobs.
  const protectedPaths = [
    '.github/workflows',
    'src/shared/app-lifecycle/identity/loupist-product.json',
    'resources/build/icon.icns',
    'resources/build/icon.ico',
    'resources/build/icon.png',
    'resources/app-icons',
    'resources/tray',
    'LICENSE'
  ]
  const staged = git('diff', '--cached', '--name-only', base, '--', ...protectedPaths)
  const changed = git('diff', '--name-only', base, '--', ...protectedPaths)
  const added = git('ls-files', '--others', '--exclude-standard', '--', ...protectedPaths)
  if (staged || changed || added) {
    throw new Error(
      `Review changes to fork-owned files before continuing:\n${staged}\n${changed}\n${added}`
    )
  }
  deepStrictEqual(
    git('diff', '--name-only', '--', 'config/electron-builder.config.cjs'),
    '',
    'Stage the desktop builder configuration before verifying.'
  )
  const previous = JSON.parse(git('show', `${base}:package.json`))
  const index = JSON.parse(git('show', ':package.json'))
  const current = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
  for (const field of [
    'name',
    'version',
    'productName',
    'desktopName',
    'bin',
    'contributors',
    'license'
  ]) {
    deepStrictEqual(index[field], previous[field], `Changed staged package.json field: ${field}`)
    deepStrictEqual(current[field], previous[field], `Changed package.json field: ${field}`)
  }
  // Loading the config also catches references left dangling by an automatic merge.
  const require = createRequire(import.meta.url)
  const product = require(path.join(root, 'src/shared/app-lifecycle/identity/loupist-product.json'))
  const builder = require(path.join(root, 'config/electron-builder.config.cjs'))
  deepStrictEqual(builder.appId, product.id, 'Changed desktop app ID.')
  deepStrictEqual(builder.productName, product.nativeName, 'Changed desktop product name.')
  const macId = process.env.LOUPIST_MAC_SIGN === 'developer-id' ? product.id : `${product.id}.local`
  deepStrictEqual(builder.mac.appId, macId, 'Changed macOS app ID.')
  for (const platform of ['win', 'linux']) {
    deepStrictEqual(
      builder[platform].appId ?? builder.appId,
      product.id,
      `Changed ${platform} app ID.`
    )
  }
  deepStrictEqual(builder.linux.executableName, product.slug, 'Changed Linux executable name.')
  deepStrictEqual(
    builder.win.executableName,
    product.nativeName,
    'Changed Windows executable name.'
  )
  deepStrictEqual(builder.publish, null, 'Desktop publishing must stay disabled.')
  for (const [section, settings] of Object.entries(builder)) {
    deepStrictEqual(settings?.publish ?? null, null, `Unexpected ${section} publisher.`)
  }
  console.log(
    `Verified ${current.productName} ${current.version} identity, icons, license, CLI names, workflows and desktop packaging.`
  )
}

function main() {
  const { values } = parseArgs({
    options: { base: { type: 'string' }, upstream: { type: 'string' }, verify: { type: 'boolean' } }
  })
  if (values.verify && (!values.base || !values.upstream)) {
    throw new Error('Use --verify with the --base and --upstream commits printed before merging.')
  }
  const base = commit(values.base ?? 'HEAD')
  const target = commit(values.upstream ?? 'refs/remotes/upstream/main')
  const shared = git('merge-base', base, target)
  deepStrictEqual(git('merge-base', base, 'HEAD'), base, 'Base is not an ancestor of HEAD.')
  if (values.verify) {
    verify(base, target)
    return
  }
  const local = new Set(changedPaths(shared, base))
  const incoming = changedPaths(shared, target)
  const overlap = incoming.filter((file) => local.has(file))
  console.log(`--base=${base} --upstream=${target}`)
  console.log(`Common ancestor ${shared}`)
  console.log(
    `${git('rev-list', '--count', `${base}..${target}`)} incoming commits, ${incoming.length} paths, ${overlap.length} changed on both sides.`
  )
  console.log(overlap.join('\n'))
}

try {
  main()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
