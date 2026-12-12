import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type * as FsPromises from 'node:fs/promises'

const fault = vi.hoisted(() => ({
  hold: false,
  held: Promise.resolve(),
  failNext: false,
  busyPart: '',
  writes: new Array<string>()
}))

vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof FsPromises>()
  return {
    ...fs,
    rm: async (...args: Parameters<typeof fs.rm>) => {
      if (args[0] === fault.busyPart) {
        throw Object.assign(new Error('busy'), { code: 'EBUSY' })
      }
      return fs.rm(...args)
    },
    appendFile: async (...args: Parameters<typeof fs.appendFile>) => {
      const text = Buffer.isBuffer(args[1]) ? args[1].toString('utf8') : String(args[1])
      if (fault.hold) {
        fault.hold = false
        await fault.held
      }
      if (fault.failNext) {
        fault.failNext = false
        await fs.appendFile(args[0], text.slice(0, 2))
        throw Object.assign(new Error('disk full'), { code: 'ENOSPC' })
      }
      fault.writes.push(text)
      return fs.appendFile(...args)
    }
  }
})

import { AGENT_SESSION_ATTACHMENT_PART_FILE } from './agent-session-attachment-references'
import { AgentSessionAttachmentStore } from './agent-session-attachment-store'

const roots: string[] = []
afterEach(async () => {
  Object.assign(fault, {
    hold: false,
    held: Promise.resolve(),
    failNext: false,
    busyPart: '',
    writes: []
  })
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true })
  }
})

async function createStore(byteLength: number) {
  const root = await mkdtemp(join(tmpdir(), 'orca-attachment-pipeline-'))
  roots.push(root)
  const store = new AgentSessionAttachmentStore(join(root, 'attachments'), {
    hasSession: () => true
  })
  const { uploadId } = await store.stageUpload({ callerKey: 'c1', name: 'a.txt', byteLength })
  return { store, uploadId }
}

function holdFirstAppend(): () => void {
  let release = () => {}
  fault.held = new Promise<void>((resolve) => {
    release = resolve
  })
  fault.hold = true
  return release
}

describe('AgentSessionAttachmentStore pipelined appends', () => {
  it('writes queued chunks in offset order, enforces the 8-chunk queue bound, and rejects out-of-order offsets', async () => {
    const { store, uploadId } = await createStore(9)
    const release = holdFirstAppend()
    const appends = Array.from({ length: 8 }, (_, index) =>
      store.appendChunk({
        callerKey: 'c1',
        uploadId,
        offset: index,
        contentBase64: Buffer.from(String(index)).toString('base64')
      })
    )
    // 9th concurrent chunk exceeds MAX_QUEUED_APPEND_CHUNKS (8).
    await expect(
      store.appendChunk({
        callerKey: 'c1',
        uploadId,
        offset: 8,
        contentBase64: Buffer.from('8').toString('base64')
      })
    ).rejects.toThrow('Too many attachment chunks are queued')

    release()
    const results = await Promise.all(appends)
    expect(results.map((r) => r.receivedBytes)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    await expect(
      store.appendChunk({
        callerKey: 'c1',
        uploadId,
        offset: 7,
        contentBase64: Buffer.from('x').toString('base64')
      })
    ).rejects.toThrow('Attachment chunk offset is out of order')

    await store.appendChunk({
      callerKey: 'c1',
      uploadId,
      offset: 8,
      contentBase64: Buffer.from('8').toString('base64')
    })
    const committed = await store.commitUpload({ callerKey: 'c1', uploadId })
    expect(await readFile(committed.path, 'utf8')).toBe('012345678')
  })

  it('discards queued chunks when a partial append fails', async () => {
    const { store, uploadId } = await createStore(6)
    const releaseErr = holdFirstAppend()
    fault.failNext = true
    const first = store.appendChunk({
      callerKey: 'c1',
      uploadId,
      offset: 0,
      contentBase64: Buffer.from('ABCD').toString('base64')
    })
    const second = store.appendChunk({
      callerKey: 'c1',
      uploadId,
      offset: 4,
      contentBase64: Buffer.from('cd').toString('base64')
    })
    releaseErr()
    await expect(first).rejects.toThrow('disk full')
    await expect(second).rejects.toThrow('Attachment upload was not found')
    expect(fault.writes).toEqual([])
    expect(store.isUploadInFlight(uploadId)).toBe(false)
  })

  it('requires a fresh upload after a partial append to an existing prefix', async () => {
    const { store, uploadId } = await createStore(6)
    const failed = { callerKey: 'c1', uploadId }
    await store.appendBytes(failed, 0, Buffer.from('xy'))
    fault.failNext = true
    fault.busyPart = join(store.rootDir, uploadId, AGENT_SESSION_ATTACHMENT_PART_FILE)
    const append = () => store.appendBytes(failed, 2, Buffer.from('ABCD'))
    await expect(append()).rejects.toMatchObject({ code: 'ENOSPC' })
    expect(await readFile(fault.busyPart, 'utf8')).toBe('xyAB')
    await expect(append()).rejects.toThrow('Attachment upload was not found')
    await expect(store.commitUpload(failed)).rejects.toThrow('Attachment upload was not found')

    const args = { callerKey: 'c1', name: 'a.txt', byteLength: 6 }
    const fresh = { callerKey: args.callerKey, ...(await store.stageUpload(args)) }
    await store.appendBytes(fresh, 0, Buffer.from('xyABCD'))
    const committed = await store.commitUpload(fresh)
    expect(await readFile(committed.path, 'utf8')).toBe('xyABCD')
  })

  it('skips queued writes and rejects all pending chunks on mid-queue abort', async () => {
    const { store, uploadId } = await createStore(4)
    const releaseAbort = holdFirstAppend()
    const active = store.appendChunk({
      callerKey: 'c1',
      uploadId,
      offset: 0,
      contentBase64: Buffer.from('ab').toString('base64')
    })
    const queued = store.appendChunk({
      callerKey: 'c1',
      uploadId,
      offset: 2,
      contentBase64: Buffer.from('cd').toString('base64')
    })
    await store.abortUpload({ callerKey: 'c1', uploadId })
    releaseAbort()
    await expect(active).rejects.toThrow('Attachment upload was not found')
    await expect(queued).rejects.toThrow('Attachment upload was not found')
    expect(fault.writes).toEqual(['ab'])
    expect(store.isUploadInFlight(uploadId)).toBe(false)
  })
})
