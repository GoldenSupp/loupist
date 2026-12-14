import { profileStorage } from '../../loupist/storage/client'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import {
  agentViewProposal,
  settingsCommand,
  viewDesign,
  type SettingsCommand,
  type SettingsSnapshot
} from '../../../shared/portfolio/knowledge-settings'

export type SettingsOwner = {
  directory: string
  profileId: string
  profileCreatedAt: number
  kind: 'project' | 'bot'
  id: string
  createdAt: number
  draftKey?: string
}
const maxBytes = 256 * 1024
const format = lazyZodSchema(() => {
  const key = z.string().regex(/^[a-f0-9]{64}$/)
  const counter = z.int().nonnegative()
  return z
    .strictObject({
      schema: z.literal(1),
      owner: key,
      serial: counter,
      revision: counter,
      current: viewDesign.nullable(),
      drafts: z
        .array(
          z.strictObject({ key, base: counter, by: z.enum(['agent', 'user']), design: viewDesign })
        )
        .max(64)
    })
    .refine(
      (row) =>
        row.serial >= row.revision + row.drafts.length &&
        (row.revision === 0) === (row.current === null) &&
        row.drafts.every((draft) => draft.base <= row.revision) &&
        new Set(row.drafts.map((draft) => draft.key)).size === row.drafts.length
    )
})
type Row = z.infer<typeof format>

const writing = new Set<string>()
const readers = new Map<string, Set<() => void>>()

function ensure(ok: unknown): asserts ok {
  if (!ok) {
    throw new Error('View settings unavailable')
  }
}
function digest(parts: unknown[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}
function locate(owner: SettingsOwner) {
  const { directory, profileId, profileCreatedAt, kind, id, createdAt, draftKey } = owner
  ensure(
    isAbsolute(directory) &&
      profileId &&
      id &&
      (kind === 'bot' || kind === 'project') &&
      Number.isSafeInteger(createdAt) &&
      Number.isSafeInteger(profileCreatedAt)
  )
  const key = digest(['local', profileId, profileCreatedAt, kind, id, createdAt])
  return {
    directory,
    key,
    path: join(directory, `knowledge-views-${key}.json`),
    draft: digest([key, draftKey])
  }
}
type File = ReturnType<typeof locate>

async function legacy(file: File): Promise<{ row: Row; raw: Buffer | null }> {
  ensure((await realpath(file.directory)) === file.directory)
  const stat = await lstat(file.path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') {
      return null
    }
    throw error
  })
  if (!stat) {
    return {
      row: { schema: 1, owner: file.key, serial: 0, revision: 0, current: null, drafts: [] },
      raw: null
    }
  }
  ensure(stat.isFile() && stat.nlink === 1 && stat.size > 0 && stat.size <= maxBytes)
  const handle = await open(file.path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const actual = await handle.stat()
    ensure(
      actual.isFile() &&
        actual.dev === stat.dev &&
        actual.ino === stat.ino &&
        actual.size === stat.size &&
        actual.nlink === 1
    )
    const raw = Buffer.alloc(stat.size)
    ensure((await handle.read(raw)).bytesRead === stat.size)
    const row = format.parse(JSON.parse(raw.toString('utf8')))
    ensure(row.owner === file.key && Buffer.from(JSON.stringify(row)).equals(raw))
    return { row, raw }
  } finally {
    await handle.close()
  }
}
async function load(file: File) {
  const storage = profileStorage(file.directory)
  const record = { family: 'views' as const, scope: file.key }
  const { body, version } = await storage.read(
    record,
    () => true,
    async () => (await legacy(file)).raw
  )
  const row = body
    ? format.parse(JSON.parse(body.toString()))
    : format.parse({
        schema: 1,
        owner: file.key,
        serial: 0,
        revision: 0,
        current: null,
        drafts: []
      })
  ensure(row.owner === file.key)
  return { row, version, record, storage }
}
function snapshot(row: Row, file: File): SettingsSnapshot {
  const draft = row.drafts.find((entry) => entry.key === file.draft)
  const { schema, serial, revision, current } = row
  return {
    schema,
    serial,
    revision,
    current,
    draft: draft?.design ?? null,
    draftBase: draft?.base ?? null,
    draftBy: draft?.by ?? null
  }
}
export async function readSettings(owner: SettingsOwner) {
  const file = locate(owner)
  return snapshot((await load(file)).row, file)
}

// A live graph must retire even when its own enabled bit survives a new revision.
export async function observeView(owner: SettingsOwner, view: 'world' | 'lens', stop: () => void) {
  const file = locate(owner)
  ensure(!writing.has(file.path))
  const active = readers.get(file.path) ?? new Set()
  readers.set(file.path, active)
  const revoke = () => stop()
  active.add(revoke)
  function dispose() {
    active.delete(revoke)
    if (!active.size && readers.get(file.path) === active) {
      readers.delete(file.path)
    }
  }
  try {
    const { current } = await readSettings(owner)
    ensure(
      active.has(revoke) &&
        !writing.has(file.path) &&
        (!current || (current.mode === 'configured' && current[view].enabled))
    )
    return dispose
  } catch (error) {
    dispose()
    throw error
  }
}

export async function readAgentSettings(owner: SettingsOwner, check: () => void) {
  ensure(owner.draftKey)
  check()
  const settings = await readSettings(owner)
  check()
  return settings.draftBy === 'user'
    ? { ...settings, draft: null, draftBase: null, draftBy: null }
    : settings
}
export async function proposeSettings(owner: SettingsOwner, input: unknown, check: () => void) {
  const { base, design } = agentViewProposal.parse(input)
  return write(owner, { op: 'draft', base, design }, check, 'agent')
}
export async function cancelProposal(owner: SettingsOwner, base: number, check: () => void) {
  return write(owner, { op: 'discard', base }, check, 'agent')
}
export async function changeSettings(
  owner: SettingsOwner,
  input: SettingsCommand,
  check: () => void
) {
  return write(owner, input, check, 'user')
}
// The admitted profile has one main process. Serialize its asynchronous writes by owner.
async function write(
  owner: SettingsOwner,
  input: SettingsCommand,
  check: () => void,
  by: 'agent' | 'user'
) {
  const command = settingsCommand.parse(input)
  const file = locate(owner)
  check()
  ensure(command.op !== 'read' && !writing.has(file.path))
  writing.add(file.path)
  try {
    const { row, version, record, storage } = await load(file)
    check()
    ensure(row.serial === command.base)
    if (by === 'agent') {
      ensure(
        owner.draftKey &&
          command.op !== 'save' &&
          !row.drafts.some((d) => d.key === file.draft && d.by === 'user')
      )
    }
    const drafts = row.drafts.filter((draft) => draft.key !== file.draft)
    if (command.op === 'discard') {
      ensure(drafts.length !== row.drafts.length)
    }
    if (command.op === 'draft') {
      drafts.push({ key: file.draft, by, base: row.revision, design: command.design })
    }
    const publishing = command.op === 'save'
    const next = format.parse({
      ...row,
      serial: row.serial + 1,
      revision: row.revision + Number(publishing),
      current: publishing ? command.design : row.current,
      drafts
    })
    const bytes = Buffer.from(JSON.stringify(next))
    ensure(bytes.length <= maxBytes)
    check()
    if (publishing) {
      const active = readers.get(file.path)
      if (active) {
        const stops = Array.from(active)
        active.clear()
        readers.delete(file.path)
        for (const stop of stops) {
          stop()
        }
      }
    }
    check()
    await storage.write(record, version, bytes, () => {
      check()
      return true
    })
    check()
    return snapshot(next, file)
  } finally {
    writing.delete(file.path)
  }
}
