import assert from 'node:assert/strict'
import { createRequire, registerHooks } from 'node:module'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'

export function registerSourceHooks() {
  const src = new URL('../../../src/', import.meta.url)
  registerHooks({
    load(url, ctx, next) {
      const result = next(url, ctx)
      if (url.endsWith('/windows-security-addon.ts')) {
        assert.ok(typeof result.source === 'string')
        return {
          ...result,
          source: `const __filename=import.meta.filename, __dirname=import.meta.dirname;\n${result.source}`
        }
      }
      return result
    },
    resolve(spec, ctx, next) {
      const local = ctx.parentURL?.startsWith(src.href) && /^\.{1,2}\//.test(spec)
      return next(local && !spec.split('/').at(-1).includes('.') ? `${spec}.ts` : spec, ctx)
    }
  })
}

export async function prepareWindows(directory, storePath, phase) {
  if (process.platform === 'win32' && phase === 'stage') {
    const security = createRequire(import.meta.url)('@orca/windows-security')
    const { hardenedDaclSddl } =
      await import('../../../src/shared/secure-storage/windows-secure-dacl.ts')
    security.setDaclSddl(directory, hardenedDaclSddl(security.currentUserSid(), true))
    await writeFile(storePath, '', { flag: 'wx' })
  }
}

export async function verifyBinary(module, identity, directory) {
  const { binaryEnvelope } = await import('../../../src/main/aie/knowledge-addon.ts')
  const path = join(directory, 'binary.sqlite')
  const session = randomUUID()
  const invoke = (command) => JSON.parse(module.knowledgeV1(JSON.stringify({ session, command })))
  assert.equal(invoke({ op: 'open', path }).Ok, 1)
  try {
    const scope = JSON.stringify({ hostId: 'local', owner: { project: 'fixture' } })
    const doc = {
      settings: {
        fields: {
          version: 1,
          fields: [{ id: 'item', kind: 'text', label: 'Item' }],
          view: null,
          operations: []
        }
      },
      pins: []
    }
    const db = new DatabaseSync(path)
    try {
      db.prepare('INSERT INTO scope_access VALUES(?,?,1,1)').run(scope, identity.principal.viewerId)
      db.prepare(
        "INSERT INTO config(scope,revision,parent,document,preview_hash,approved_by,request_id) VALUES(?,1,0,?,'a','b','c')"
      ).run(scope, JSON.stringify(doc))
    } finally {
      db.close()
    }
    const word = new Int32Array(new SharedArrayBuffer(4))
    const author = { op: 'author', identity, version: 1, scopeEpoch: '1', configRevision: '1' }
    const { verifyImportPreviews } = await import('./knowledge-import-smoke.ts')
    verifyImportPreviews((operation) => {
      const command = {
        ...author,
        action: 'journal',
        request: { destination: 'd'.repeat(64), view: 'world', operation }
      }
      const reply = JSON.parse(module.knowledgeV1(JSON.stringify({ session, command }), word))
      assert.ok('Ok' in reply, JSON.stringify(reply))
      return reply.Ok
    })
    const source = `${'\t'.repeat(65533)}한`
    const object = {
      sourceId: 'a'.repeat(64),
      objectId: 'b'.repeat(64),
      revision: 'c'.repeat(64),
      representation: 'text'
    }
    const command = {
      ...author,
      action: 'capture',
      object,
      source,
      selection: { start: 65533, end: 65536 },
      routeId: `world.${object.sourceId}.65533.65536`
    }
    const payload = Buffer.from(JSON.stringify({ session, command }))
    assert.ok(payload.length > 131072)
    const bytes = binaryEnvelope(payload)
    assert.throws(() => module.knowledgeV1(payload.toString(), word))
    const dispatch = (input) => JSON.parse(module.knowledgeBinaryV1(input, word))
    assert.equal(
      dispatch(bytes).Ok.pin.selectedDigest,
      createHash('sha256').update('한').digest('hex')
    )
    for (const offset of [4, 10, 43, bytes.length - 1]) {
      const corrupt = Buffer.from(bytes)
      corrupt[offset] ^= 1
      assert.deepEqual(dispatch(corrupt), { Err: 'invalid' })
    }
    Atomics.store(word, 0, 1)
    assert.deepEqual(dispatch(bytes), { Err: 'denied' })
  } finally {
    invoke({ op: 'close' })
  }
}
