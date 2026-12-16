import { execFileSync, spawnSync } from 'node:child_process'
import { batchPaths } from '../../ci/main-push-lint/oxlint-batches.mjs'

export function resolveMergeBase(root, requested) {
  const explicit = requested ?? process.env.ORCA_CODE_QUALITY_BASE
  for (const ref of explicit === undefined ? ['origin/main', 'main'] : [explicit]) {
    if (!ref || ref.startsWith('-')) {
      throw new Error('Expected a commit or ref. Pass --base=<verified-commit>.')
    }
    const result = spawnSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], {
      cwd: root,
      encoding: 'utf8'
    })
    if (result.status === 0) {
      const commit = result.stdout.trim()
      const mergeBase = execFileSync('git', ['merge-base', commit, 'HEAD'], {
        cwd: root,
        encoding: 'utf8'
      }).trim()
      return { ref, mergeBase }
    }
  }
  throw new Error(
    `Could not resolve ${explicit ?? 'origin/main or main'} to a commit. Pass --base=<verified-commit>.`
  )
}

export function runGit(root, args) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  })
}

export function* fileDiffs(root, base, files, renamedSources) {
  const args = [
    '--literal-pathspecs',
    'diff',
    '--no-ext-diff',
    '--src-prefix=a/',
    '--dst-prefix=b/',
    '--unified=0',
    '--no-color'
  ]
  const single = (file) => {
    const source = renamedSources.get(file)
    return runGit(root, [
      ...args,
      '--find-renames',
      base,
      '--',
      ...(source ? [source, file] : [file])
    ])
  }
  const ordinary = files.filter((file) => !renamedSources.has(file))
  for (const batch of batchPaths(ordinary)) {
    const diff = runGit(root, [...args, '--no-renames', base, '--', ...batch])
    const patches = new Map()
    for (const patch of diff.split(/^(?=diff --git )/m)) {
      const header = patch.slice(0, patch.indexOf('\n'))
      patches.set(header, patches.has(header) ? null : patch)
    }
    // Only reuse an exact, unique header. Quoted paths and type changes get their own diff.
    for (const file of batch) {
      yield [file, patches.get(`diff --git a/${file} b/${file}`) ?? single(file)]
    }
  }
  for (const file of files) {
    if (renamedSources.has(file)) {
      yield [file, single(file)]
    }
  }
}
