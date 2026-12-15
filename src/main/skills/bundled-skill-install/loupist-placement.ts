import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { SkillRun } from './bundled-skill-op-application'
import { classifyBundledSkillPath } from './bundled-skill-classification'
import type {
  BundledSkillOp,
  BundledSkillObserved
} from '../../../shared/skills/bundled/bundled-skill-plan'
import type { BundledSkillPlanInput } from './bundled-skill-plan'
import { bundledSkillPathKey, linkPointsAt } from './bundled-skill-targets'

type Input = Pick<BundledSkillPlanInput, 'stateDirectory' | 'filesystem' | 'destination'>

function placementFile(input: Input, location: string) {
  const id = createHash('sha256').update(location).digest('hex')
  return join(input.stateDirectory, 'loupist-placements', `${id}.json`)
}

async function placement(input: Input, path: string, observed: BundledSkillObserved) {
  const { filesystem } = input
  const parent = await filesystem.realpath(dirname(path))
  const stamp = await filesystem.stat(path)
  const content =
    observed.kind === 'link'
      ? { target: observed.target }
      : observed.kind === 'folder' && observed.skillDigest
        ? { digest: observed.skillDigest }
        : null
  if (!parent || !content || stamp?.mtimeMs == null) {
    return
  }
  const fileStamp =
    observed.kind === 'folder' ? await filesystem.stat(join(path, 'SKILL.md')) : undefined
  if (observed.kind === 'folder' && fileStamp?.kind !== 'file') {
    return
  }
  const location = bundledSkillPathKey(path)
  return {
    file: placementFile(input, location),
    text: JSON.stringify({ version: 1, location, parent, stamp, fileStamp, ...content })
  }
}

export async function ownsPlacement(input: Input, path: string, observed: BundledSkillObserved) {
  if (input.destination.scope !== 'global') {
    return true
  }
  const receipt = await placement(input, path, observed)
  return !!receipt && (await readFile(receipt.file, 'utf8').catch(() => null)) === receipt.text
}

/** Edits keep a folder visible, but never authorize replacing or retiring its contents. */
export async function ownsPlacedFolder(input: Input, path: string) {
  if (input.destination.scope !== 'global') {
    return true
  }
  const location = bundledSkillPathKey(path)
  const parent = await input.filesystem.realpath(dirname(path))
  const stamp = await input.filesystem.stat(path)
  if (!parent || stamp?.kind !== 'directory' || !stamp.identity) {
    return false
  }
  try {
    const receipt = JSON.parse(await readFile(placementFile(input, location), 'utf8'))
    return (
      receipt?.version === 1 &&
      receipt.location === location &&
      receipt.parent === parent &&
      receipt.stamp?.kind === 'directory' &&
      receipt.stamp.identity === stamp.identity
    )
  } catch {
    return false
  }
}

export async function recordPlacement(input: Input, path: string, observed: BundledSkillObserved) {
  if (input.destination.scope !== 'global') {
    return
  }
  const receipt = await placement(input, path, observed)
  if (!receipt) {
    return
  }
  await mkdir(dirname(receipt.file), { recursive: true, mode: 0o700 })
  const temp = `${receipt.file}.${randomUUID()}`
  await writeFile(temp, receipt.text, { mode: 0o600, flag: 'wx' })
  try {
    await rename(temp, receipt.file)
  } finally {
    await unlink(temp).catch(() => {})
  }
}

export async function recordInstalledOp(run: SkillRun, op: BundledSkillOp) {
  if (!op.content || run.input.destination.scope !== 'global') {
    return
  }
  const { observed, folderClass } = await classifyBundledSkillPath(
    run.input.filesystem,
    op.path,
    run.source,
    run.entry.digest
  )
  if (
    op.content === 'files'
      ? folderClass === 'current'
      : observed.kind === 'link' &&
        op.linkTarget &&
        (await linkPointsAt(
          run.input.filesystem,
          op.path,
          { target: observed.target, linked: await run.input.filesystem.realpath(op.path) },
          (await run.input.filesystem.realpath(op.linkTarget)) ?? op.linkTarget
        ))
  ) {
    await recordPlacement(run.input, op.path, observed)
  }
}
