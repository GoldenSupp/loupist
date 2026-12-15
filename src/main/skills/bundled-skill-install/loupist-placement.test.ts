import { realpath, rename } from 'node:fs/promises'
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
  EDITED_TEXT,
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

test('a native agent link follows a global rename and retires its old slot', async () => {
  const home = await makeSkillHome()
  const initial = serviceInput(home, { agents: ['claude'] })
  await installBundledSkills(initial, (await previewBundledSkillInstall(initial)).planDigest)
  expect(await realpath(home.claude)).toBe(home.shared)
  const next = {
    ...initial,
    installedOnly: true,
    sources: [
      {
        ...NEW_SOURCE,
        name: 'renamed',
        aliases: [NAME],
        text: NEW_SOURCE.text.replace(NAME, 'renamed')
      }
    ]
  }
  await installBundledSkills(next, (await previewBundledSkillInstall(next)).planDigest)
  expect(await realpath(join(home.home, '.claude', 'skills', 'renamed'))).toBe(
    join(home.home, '.agents', 'skills', 'renamed')
  )
  await expect(realpath(home.claude)).rejects.toMatchObject({ code: 'ENOENT' })
})
test('unowned edited copies do not trigger global freshness nudges', async () => {
  const home = await makeSkillHome()
  await writeCopy(home.shared, OLD_TEXT, { extra: 'edit' })
  const plan = await previewBundledSkillInstall(serviceInput(home, { installedOnly: true }))
  expect(plan.skills.flatMap((s) => s.ops)).toEqual([])
})

test('editing an installed folder keeps its nudge without granting automatic replacement', async () => {
  const home = await makeSkillHome()
  const input = serviceInput(home, { agents: [] })
  const initial = { ...input, sources: [{ ...NEW_SOURCE, text: OLD_TEXT }] }
  await installBundledSkills(initial, (await previewBundledSkillInstall(initial)).planDigest)
  const preview = async () =>
    (await previewBundledSkillInstall({ ...input, installedOnly: true })).skills.flatMap(
      (s) => s.ops
    )
  await writeCopy(home.shared, EDITED_TEXT)
  expect(await preview()).toMatchObject([{ kind: 'leave', reason: 'edited' }])
  await writeCopy(home.shared, OLD_TEXT, { extra: 'agent metadata' })
  expect(await preview()).toMatchObject([{ kind: 'leave', reason: 'edited' }])
  await rename(home.shared, join(home.root, 'removed'))
  await writeCopy(home.shared, EDITED_TEXT)
  expect(await preview()).toEqual([])
})

test('a newer build without this profile’s receipt is protected from downgrade', async () => {
  const home = await makeSkillHome()
  const input = serviceInput(home, { agents: [] })
  await installBundledSkills(input, (await previewBundledSkillInstall(input)).planDigest)
  const earlier = await previewBundledSkillInstall({
    ...input,
    stateDirectory: join(home.root, 'other-profile'),
    sources: [{ ...NEW_SOURCE, text: OLD_TEXT, releasedDigests: [] }]
  })
  expect(earlier.skills[0].ops).toMatchObject([
    { kind: 'leave', reason: 'other-build', replaceable: false }
  ])
})
