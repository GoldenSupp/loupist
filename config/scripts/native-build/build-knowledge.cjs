const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { chmodSync, copyFileSync, mkdirSync, readFileSync } = require('node:fs')
const { dirname, join, resolve } = require('node:path')

const root = resolve(__dirname, '../../..')
const source = join(root, 'native/loupist-knowledge-node')

function knowledgeDigest(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

async function buildKnowledge(platform, arch, sign) {
  if (
    platform !== process.platform ||
    !['darwin', 'win32'].includes(platform) ||
    arch !== process.arch
  ) {
    throw new Error('Build Knowledge on the target Mac or Windows architecture')
  }
  const dir = join(root, '.cache/knowledge', `${platform}-${arch}`)
  const file = join(dir, 'knowledge.node')
  mkdirSync(dir, { recursive: true })
  execFileSync('cargo', ['build', '--locked', '--release', '--target-dir', dir], {
    cwd: source,
    stdio: 'inherit',
    env: platform === 'darwin' ? { ...process.env, MACOSX_DEPLOYMENT_TARGET: '13.4' } : process.env
  })
  if (platform === 'darwin') {
    execFileSync(
      'clang',
      [
        '-mmacosx-version-min=13.4',
        '-O2',
        '-bundle',
        '-undefined',
        'dynamic_lookup',
        '-I',
        resolve(dirname(process.execPath), '../include/node'),
        join(source, 'addon.c'),
        join(dir, 'release/libloupist_knowledge_node.a'),
        '-o',
        file
      ],
      { stdio: 'inherit' }
    )
    // The asar pins the signed bytes, so the outer signer must leave them intact.
    await sign(file)
    chmodSync(file, 0o755)
  } else {
    for (const name of ['addon.c', 'binding.gyp']) {
      copyFileSync(join(source, name), join(dir, name))
    }
    execFileSync(process.execPath, [require.resolve('node-gyp/bin/node-gyp.js'), 'rebuild'], {
      cwd: dir,
      stdio: 'inherit'
    })
    copyFileSync(join(dir, 'build/Release/knowledge.node'), file)
  }
  execFileSync(process.execPath, [
    '-e',
    "if(!['knowledgeV1','knowledgeBinaryV1'].every(key=>typeof require(process.argv[1])[key] === 'function')) process.exit(1)",
    file
  ])
  return { file, digest: knowledgeDigest(file) }
}

module.exports = { buildKnowledge, knowledgeDigest }
