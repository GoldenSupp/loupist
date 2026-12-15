import { rename } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { isBundledSkillAutoUpdateOp } from '../../../shared/skills/bundled/bundled-skill-summary'
import { buildBundledSkillPlan } from './bundled-skill-plan'
import { BUNDLED_SKILL_SOURCES } from './bundled-skill-sources'
import { nativeBundledSkillFilesystem } from './bundled-skill-filesystem'
import {
  autoUpdateInstalledBundledSkills,
  installBundledSkills,
  previewBundledSkillInstall
} from './bundled-skill-installation'
import {
  makeSkillHome,
  removeSkillHomes,
  serviceInput,
  writeCopy,
  OLD_TEXT,
  NEW_SOURCE,
  NAME
} from './testing/bundled-skill-home'
import upstream from './testing/orca-1c42acac.json'

afterEach(removeSkillHomes)
test('a clean Loupist profile cannot claim any of the eleven released Orca placements', async () => {
  const home = await makeSkillHome()
  expect(Object.keys(upstream)).toHaveLength(11)
  for (const [name, text] of Object.entries(upstream)) {
    await writeCopy(join(home.home, '.agents', 'skills', name), text)
  }
  const { plan } = await buildBundledSkillPlan({
    ...serviceInput(home, { agents: [], installedOnly: true }),
    filesystem: nativeBundledSkillFilesystem,
    sources: BUNDLED_SKILL_SOURCES
  })
  const ops = plan.skills.flatMap((skill) => skill.ops)
  expect(ops.filter(isBundledSkillAutoUpdateOp)).toEqual([])
  expect(ops.filter((op) => op.previous?.length || op.kind === 'replace')).toEqual([])
})
test('only the location installed by this profile can be silently updated', async () => {
  const home = await makeSkillHome()
  const initial = {
    ...serviceInput(home, { agents: [] }),
    sources: [{ ...NEW_SOURCE, text: OLD_TEXT }]
  }
  await installBundledSkills(initial, (await previewBundledSkillInstall(initial)).planDigest)
  await writeCopy(home.claude, OLD_TEXT)
  const result = await autoUpdateInstalledBundledSkills({ ...serviceInput(home), names: [NAME] })
  expect(result.skills.flatMap((skill) => skill.ops.map((op) => [op.path, op.status]))).toEqual([
    [home.shared, 'done']
  ])
})

test('a replacement with identical released bytes does not inherit the old placement', async () => {
  const home = await makeSkillHome()
  const initial = {
    ...serviceInput(home, { agents: [] }),
    sources: [{ ...NEW_SOURCE, text: OLD_TEXT }]
  }
  await installBundledSkills(initial, (await previewBundledSkillInstall(initial)).planDigest)
  await rename(home.shared, join(home.root, 'removed'))
  await writeCopy(home.shared, OLD_TEXT)
  const result = await autoUpdateInstalledBundledSkills({ ...serviceInput(home), names: [NAME] })
  expect(result.skills.flatMap((skill) => skill.ops)).toEqual([])
})
