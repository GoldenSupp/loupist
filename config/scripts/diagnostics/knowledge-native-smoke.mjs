import { registerSourceHooks, verifyBinary, prepareWindows } from './knowledge-binary-smoke.mjs'
// Node 24 --experimental-transform-types. Supply a trusted absolute .node path and optional build SHA-256.
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'

const hash = (x) => createHash('sha256').update(x).digest('hex')
if (isMainThread) {
  const addonPath = process.argv[2]
  assert.ok(addonPath && isAbsolute(addonPath) && addonPath.endsWith('.node'))
  const addonSha256 = process.argv[3] ?? hash(await readFile(addonPath))
  const directory = await mkdtemp(join(tmpdir(), 'knowledge-smoke-'))
  try {
    const phases = 'stage unconfirmed confirmed committed cleanup terminate reopen'.split(' ')
    for (const phase of phases) {
      const worker = new Worker(new URL(import.meta.url), {
        workerData: { directory, addonPath, addonSha256, phase },
        resourceLimits: {
          maxOldGenerationSizeMb: 64,
          maxYoungGenerationSizeMb: 8,
          codeRangeSizeMb: 64
        }
      })
      const exit = once(worker, 'exit')
      const timeout = setTimeout(() => void worker.terminate(), 15000)
      const choices = []
      let finished = false
      worker.on('message', (message) => {
        if (message.kind === 'invite') {
          assert.deepEqual(Object.keys(message), ['kind', 'ticket', 'scenario'])
          const turn = message.scenario === 'cancel' ? 'cancel' : 'display'
          worker.postMessage({ ticket: message.ticket, turn })
        } else if (message.kind === 'present') {
          const { ticket, scenario, prompt } = message
          assert.equal(prompt.user.actor, 'user')
          assert.equal(prompt.user.principal.projectId, 'fixture')
          assert.equal(prompt.review.draft.base, prompt.input.base)
          assert.doesNotMatch(JSON.stringify(prompt), /"(grantEpoch|binding|slot)"/)
          const choice = scenario === 'decline' ? 'decline' : 'approve'
          choices.push(scenario)
          const requestId = scenario === 'wrong' ? randomUUID() : prompt.requestId
          const turn = scenario === 'dismiss' ? 'cancel' : 'answer'
          worker.postMessage({ ticket, turn, choice, requestId })
        } else if (message.kind === 'parked') {
          assert.equal(phase, 'terminate')
          assert.equal(message.retained, 1)
          finished = true
          console.log(phase, 'terminating with one retained review')
          void worker.terminate()
        } else {
          assert.equal(finished, false)
          finished = true
          assert.equal(message.kind, 'done')
          assert.equal(message.retained, 0)
          console.log(phase, JSON.stringify({ choices, ...message }))
        }
      })
      try {
        const [code] = await exit
        assert.equal(finished, true)
        assert.equal(code, phase === 'terminate' ? 1 : 0)
      } finally {
        clearTimeout(timeout)
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
} else {
  await run()
}

async function run() {
  const { phase, directory, addonPath } = workerData
  registerSourceHooks()
  const { DatabaseSync } = await import('node:sqlite')
  const { openKnowledgeNative } = await import('../../../src/main/loupist/knowledge-native.ts')
  const { createKnowledgeHost } = await import('../../../src/main/loupist/knowledge-host.ts')
  const { Receipts, applyReceiptRequest } = await import('../../../src/main/loupist/receipts.ts')
  const storePath = join(directory, 'knowledge.db')
  await prepareWindows(directory, storePath, phase)
  const receipts = new Receipts(join(directory, 'execution-v1.sqlite'))
  const agent = {
    principal: {
      hostId: 'local',
      projectId: 'fixture',
      workspaceId: 'folder:test',
      viewerId: 'viewer',
      callerKey: 'tool'
    },
    ownerKind: 'project',
    storeWorkspaceId: 'mapped',
    sessionId: 'session',
    epoch: 'one',
    actor: 'agent'
  }
  const user = { ...agent, principal: { ...agent.principal, callerKey: 'trusted' }, actor: 'user' }
  let actor = user,
    retain = true,
    use = true,
    write = true,
    connected = true,
    denyHead = false,
    fault
  const options = {
    addonPath,
    addonSha256: workerData.addonSha256,
    storePath,
    current: () => actor,
    canUse: () => use,
    canWrite: () => retain && write
  }
  const open = (changes) => openKnowledgeNative({ ...options, ...changes })
  if (phase === 'stage') {
    const missing = join(directory, 'missing.node')
    const fallback = 'globalThis.fallbackRan=true; module.exports={knowledgeV1:()=>\'{"Ok":1}\'}'
    await writeFile(`${missing}.js`, fallback)
    await assert.rejects(open({ addonPath: missing }), /missing-binary/)
    await mkdir(missing)
    await writeFile(join(missing, 'index.js'), fallback)
    await assert.rejects(open({ addonPath: missing }), /missing-binary/)
    assert.equal(globalThis.fallbackRan, undefined)
    await assert.rejects(open({ addonSha256: '0'.repeat(64) }), /missing-binary/)
    const invalid = join(directory, 'invalid.node')
    await writeFile(invalid, 'invalid')
    await assert.rejects(
      open({ addonPath: invalid, addonSha256: hash('invalid') }),
      /missing-binary/
    )
  }
  const probe = await open()
  probe.close()
  const module = createRequire(import.meta.url)(addonPath)
  const invoke = module.knowledgeV1
  if (phase === 'stage') {
    await verifyBinary(module, user, directory)
  }
  module.knowledgeV1 = undefined
  await assert.rejects(open(), /missing-binary/)
  const events = []
  let previous
  module.knowledgeV1 = (raw) => {
    const { command } = JSON.parse(raw)
    const op = command.op === 'call' ? JSON.parse(command.request).action : command.op
    if (op === 'preview') {
      previous = raw
    }
    if (
      (op === 'confirm' && fault === 'before') ||
      (op === 'close' && ['predrop', 'both', 'lostOpen'].includes(fault)) ||
      (op === 'release' && fault === 'both')
    ) {
      throw new Error('before dispatch')
    }
    const result = invoke(raw)
    if (op === 'confirm' && fault === 'stale') {
      grants(false)
    }
    if (!['release', 'count'].includes(op)) {
      events.push(op)
    }
    if (op === 'preview' && fault === 'malformed') {
      return '{"Ok":{}}'
    }
    if (op === fault || (op === 'open' && fault === 'lostOpen')) {
      throw new Error('lost reply')
    }
    return result
  }
  for (fault of ['open', 'lostOpen']) {
    await assert.rejects(open(), /unavailable/)
  }
  fault = undefined
  let owner = await open()
  await assert.rejects(open(), /unavailable/)
  const scope = JSON.stringify({ hostId: 'local', owner: { project: 'fixture' } })
  const object = { sourceId: 'source', objectId: 'object', revision: 'r1', representation: 'text' }
  const key = JSON.stringify(['local', object])
  const digest = hash('example')
  const binding = hash(
    JSON.stringify(['aie.knowledge.v1', 'binding', [scope, 'route', 1, 'source']])
  )
  const citation = {
    object,
    routeId: 'route',
    binding,
    grantEpoch: 1,
    digest,
    selectedDigest: digest
  }
  const pin = { ...citation, selection: { start: 0, end: 7 } }
  const fields = [{ id: 'item', kind: 'text', label: 'Item' }]
  const view = { kind: 'field', fieldId: 'item' }
  const settings = { fields: { version: 1, fields, view, operations: [] } }
  const document = { settings, pins: [pin] }
  const off = { settings: 'off', pins: [] }
  const refs = { vaultId: 'vault', worldRef: 'world', lensRef: 'lens' }
  const input = { version: 1, requestId: 'choose', base: 0, ...refs }
  const definition = { world: { ...object, digest }, lens: { ...object, digest }, document }
  const disable = { ...input, worldRef: 'off', requestId: 'disable', base: 1 }
  function sql(action) {
    const db = new DatabaseSync(storePath)
    try {
      return action(db)
    } finally {
      db.close()
    }
  }
  const grants = (enabled) =>
    sql((db) => db.prepare('UPDATE route_access SET enabled=?').run(Number(enabled)))
  const count = (table) => sql((db) => db.prepare(`SELECT count(*) n FROM ${table}`).get().n)
  const lookup = (request) =>
    receipts.transaction(
      (db) => db.prepare('SELECT draft FROM knowledge_stages WHERE request=?').get(request)?.draft
    )
  const latest = () =>
    receipts.transaction((db) =>
      JSON.parse(
        db.prepare('SELECT decision FROM knowledge_decisions ORDER BY seq DESC LIMIT 1').get()
          .decision
      )
    )
  const permissions = {
    canRetain: () => retain,
    canUse: () => use,
    authorize: (_access, action, revision) =>
      use &&
      (!['stage', 'display', 'confirm', 'apply'].includes(action) || (retain && write)) &&
      !(denyHead && action === 'deliver' && revision === 2)
  }
  let scenario, parked
  function consent(display) {
    assert.equal(owner.retained(), parked ? 2 : 1)
    const ticket = randomUUID()
    const task = Promise.withResolvers()
    parked = { ticket, display, ...task }
    if (scenario !== 'superseded' && scenario !== 'shutdown') {
      parentPort.postMessage({ kind: 'invite', ticket, scenario })
    }
    return task.promise.finally(() => {
      if (parked?.ticket === ticket) {
        parked = undefined
      }
    })
  }
  parentPort.on('message', (message) => {
    if (!parked || message.ticket !== parked.ticket) {
      return
    }
    try {
      if (message.turn === 'cancel') {
        throw new Error('cancelled')
      }
      if (message.turn === 'display') {
        if (scenario === 'revoke') {
          use = false
        }
        if (scenario === 'grant') {
          grants(false)
        }
        const prompt = parked.display()
        parked.application = prompt.requestId
        parentPort.postMessage({ kind: 'present', ticket: parked.ticket, scenario, prompt })
      } else {
        if (scenario === 'withdraw') {
          write = false
        }
        if (!parked.application || message.turn !== 'answer') {
          throw new Error('invalid')
        }
        parked.resolve({ choice: message.choice, requestId: message.requestId })
      }
    } catch (error) {
      parked.reject(error)
    }
  })
  const host = createKnowledgeHost({
    profileId: 'synthetic',
    receipts,
    current: () => ({
      profileId: 'synthetic',
      identity: actor,
      native: connected ? owner.native : undefined,
      consent,
      permissions
    })
  })
  const decide = async (draft, mode, error) => {
    scenario = mode
    const result = host.requestDecision(draft)
    if (error) {
      await assert.rejects(result, error)
    } else {
      assert.deepEqual(await result, { status: 'declined' })
    }
    assert.equal(owner.retained(), 0)
  }
  const stage = (request) => host.port.stage(agent.principal, request)
  const preview = (draftId) =>
    owner.native.preview(user, { action: 'preview', version: 1, draftId })
  const inspect = () => owner.native.call(user, { action: 'inspect', version: 1 })
  const recover = async (id, committedRevision, headRevision = committedRevision) => {
    assert.deepEqual(await host.recover(id), { committedRevision, headRevision })
  }
  if (phase === 'stage') {
    assert.throws(inspect, /denied/)
    sql((db) => {
      db.prepare('INSERT INTO scope_access VALUES(?,?,1,1)').run(scope, 'viewer')
      db.prepare('INSERT INTO binding VALUES(?,?,1,?)').run(scope, 'route', 'source')
      db.prepare('INSERT INTO route_access VALUES(?,?,?,1,1,1,1)').run(scope, 'route', 'viewer')
      db.prepare('INSERT INTO passage(object_key,digest,payload) VALUES(?,?,?)').run(
        key,
        digest,
        Buffer.from('example')
      )
      db.prepare('INSERT INTO acquisition VALUES(?,?,?,1,?)').run(scope, 'route', 'viewer', key)
    })
    actor = agent
    connected = false
    await assert.rejects(stage(input), /unavailable/)
    connected = true
    retain = false
    assert.throws(() => host.remember(refs, definition), /denied/)
    retain = true
    use = false
    assert.throws(() => host.remember(refs, definition), /denied/)
    use = true
    host.remember(refs, definition)
    const nativeStage = () => owner.native.stage(agent, { action: 'stage', ...input }, document)
    for (const denied of ['retain', 'write']) {
      retain = denied !== 'retain'
      write = denied !== 'write'
      await assert.rejects(stage(input), /denied/)
      assert.throws(nativeStage, /denied/)
    }
    assert.equal(lookup('choose'), undefined)
    assert.equal(count('draft'), 0)
    write = true
    const [one, two] = await Promise.all([stage(input), stage(input)])
    assert.deepEqual(one, two)
    const id = one.draftId
    assert.equal(count('draft'), 1)
    actor = user
    write = false
    assert.throws(
      () => owner.native.call(user, { action: 'inspect', toJSON: () => ({ action: 'apply' }) }),
      /denied/
    )
    write = true
    assert.throws(
      () => owner.native.call(user, { action: 'inspect', version: 1, extra: true }),
      /invalid/
    )
    const reviews = Array.from({ length: 8 }, () => preview(id))
    assert.throws(() => preview(id), /unavailable/)
    assert.equal(owner.retained(), 8)
    for (const r of reviews) {
      r.release()
      r.release()
    }
    assert.equal(owner.retained(), 0)
    assert.throws(() => reviews[0].confirm(user, {}), /denied/)
    const bad = preview(id)
    const approval = {
      version: 1,
      draftId: id,
      requestId: 'substitute',
      base: 0,
      previewHash: '0'.repeat(64)
    }
    assert.throws(() => bad.confirm(user, approval), /denied/)
    assert.throws(() => bad.confirm(user, approval), /denied/)
    assert.equal(owner.retained(), 0)
    const other = preview(id)
    actor = { ...user, epoch: 'two' }
    assert.throws(() => other.confirm(actor, approval), /denied/)
    actor = user
    assert.equal(owner.retained(), 0)
    for (const problem of ['predrop', 'both', 'close']) {
      const held = preview(id)
      const stale = owner.native
      const { session } = JSON.parse(previous)
      const control = (command) => JSON.parse(invoke(JSON.stringify({ session, command })))
      for (const op of ['count', 'close']) {
        assert.deepEqual(control({ op, extra: true }), { Err: 'invalid' })
      }
      fault = problem
      if (problem === 'both') {
        held.release()
      } else {
        assert.throws(owner.close, /unavailable/)
      }
      assert.equal(owner.disposalPending, true)
      assert.throws(inspect, /unavailable/)
      assert.throws(() => stale.call(user, { action: 'inspect', version: 1 }), /unavailable/)
      assert.throws(() => held.confirm(user, approval), /denied/)
      const lostReply = problem === 'close'
      assert.deepEqual(control({ op: 'count' }), lostReply ? { Err: 'unavailable' } : { Ok: 1 })
      await assert.rejects(open(), /unavailable/)
      fault = undefined
      owner.close()
      assert.equal(owner.disposalPending, false)
      held.release()
      owner = await open()
      const fresh = preview(id)
      assert.deepEqual(control({ op: 'close' }), { Ok: null })
      assert.equal(owner.retained(), 1)
      fresh.release()
      assert.equal(owner.retained(), 0)
    }
    const discarded = preview(id)
    fault = 'release'
    discarded.release()
    assert.throws(inspect, /unavailable/)
    fault = undefined
    owner = await open()
    assert.equal(owner.retained(), 0)
    const old = preview(id)
    const oldRequest = previous
    owner.close()
    owner.close()
    const different = await open({ storePath: join(directory, 'other.db') })
    assert.deepEqual(JSON.parse(invoke(oldRequest)), { Err: 'unavailable' })
    assert.equal(different.retained(), 0)
    different.close()
    owner = await open()
    assert.deepEqual(JSON.parse(invoke(oldRequest)), { Err: 'unavailable' })
    assert.throws(() => old.confirm(user, approval), /denied/)
    assert.equal(owner.retained(), 0)
    fault = 'malformed'
    await decide(id, 'malformed', /unavailable/)
    fault = undefined
    await decide(id, 'cancel', /unavailable/)
    await decide(id, 'dismiss', /unavailable/)
    await decide(id, 'wrong', /denied/)
    await decide(id, 'revoke', /denied/)
    use = true
    await decide(id, 'grant', /denied/)
    grants(true)
    await decide(id, 'withdraw', /denied/)
    write = true
    scenario = 'superseded'
    const pending = host.requestDecision(id)
    const earlier = parked
    assert.equal(owner.retained(), 1)
    const lane = { sessionId: 'session', epoch: 'one', fence: 1 }
    const chat = { ...lane, operationId: 'op', fingerprint: 'fp', commandFingerprint: 'cmd' }
    const ids = { runId: 'run', requestId: 'request', digest: hash('digest'), agent: 'agent' }
    const run = { ...ids, version: 1, chat, status: 'unknown', revision: 1 }
    const op = { kind: 'reserve', run }
    const request = { ...lane, id: 1, scope: hash('synthetic'), agent: 'agent', op }
    assert.equal(applyReceiptRequest(receipts, request).reserved, true)
    scenario = 'decline'
    const newer = host.requestDecision(id)
    assert.equal(owner.retained(), 2)
    assert.throws(earlier.display, /stale/)
    earlier.reject(new Error('superseded'))
    await assert.rejects(pending, /unavailable/)
    assert.equal(owner.retained(), 1)
    assert.deepEqual(await newer, { status: 'declined' })
    assert.equal(owner.retained(), 0)
    assert.equal(count('confirmation'), 0)
    assert.equal(count('config'), 0)
    fault = 'before'
    await decide(id, 'before', /unavailable/)
    assert.equal(latest().state, 'pending')
    assert.equal(count('confirmation'), 0)
  } else if (phase === 'unconfirmed') {
    const id = lookup('choose')
    await assert.rejects(host.recover(id), /unconfirmed/)
    assert.equal(latest().state, 'retired')
    fault = 'confirm'
    await decide(id, 'confirm', /unavailable/)
    assert.equal(latest().state, 'pending')
    assert.equal(count('confirmation'), 1)
    assert.equal(count('config'), 0)
  } else if (phase === 'confirmed') {
    write = false
    await assert.rejects(host.recover(lookup('choose')), /denied/)
    assert.equal(count('config'), 0)
    assert.equal(count('confirmation'), 1)
    write = true
    await recover(lookup('choose'), 1)
    assert.equal(count('confirmation'), 0)
    assert.deepEqual(
      sql((db) => JSON.parse(db.prepare('SELECT document FROM config').get().document)),
      document
    )
    actor = agent
    host.remember({ ...refs, worldRef: 'off' }, { ...definition, document: off })
    const { draftId } = await stage(disable)
    actor = user
    fault = 'stale'
    await decide(draftId, 'stale', /stale/)
    assert.equal(latest().state, 'retired')
    assert.equal(count('confirmation'), 0)
    assert.equal(count('config'), 1)
    grants(true)
    fault = 'apply'
    await decide(draftId, 'apply', /unavailable/)
    assert.equal(latest().state, 'pending')
    assert.equal(count('config'), 2)
  } else if (phase === 'committed') {
    const id = lookup('choose')
    const disabled = lookup('disable')
    await recover(disabled, 2)
    retain = false
    write = false
    await recover(disabled, 2)
    const held = await host.recover(id)
    assert.deepEqual(held, { committedRevision: 1, headRevision: 2 })
    const deliver = (result) =>
      permissions.authorize(null, 'deliver', result.headRevision) ? result : undefined
    denyHead = true
    assert.equal(deliver(held), undefined)
    await assert.rejects(host.recover(id), /denied/)
    denyHead = false
    use = false
    await assert.rejects(host.recover(id), /denied/)
    use = true
    await recover(id, 1, 2)
    assert.deepEqual(inspect(), { revision: 2, state: { available: off } })
    assert.equal(events.includes('apply'), false)
    assert.equal(events.includes('confirm'), false)
    const decisions = receipts.transaction((db) =>
      db
        .prepare('SELECT decision FROM knowledge_decisions')
        .all()
        .map((row) => JSON.parse(row.decision))
        .filter((d) => d.state === 'committed')
    )
    assert.equal(decisions.length, 2)
    for (const d of decisions) {
      const query = 'SELECT body FROM receipt WHERE request_id=?'
      const row = sql((db) => db.prepare(query).get(d.apply.requestId))
      assert.deepEqual(JSON.parse(row.body), d.receipt)
    }
  } else if (phase === 'cleanup') {
    actor = agent
    const { draftId } = await stage({ ...input, base: 2, requestId: 'restart' })
    actor = user
    scenario = 'shutdown'
    const decision = host.requestDecision(draftId)
    assert.equal(owner.retained(), 1)
    parked.reject(new Error('shutdown'))
    await assert.rejects(decision, /unavailable/)
    assert.equal(owner.retained(), 0)
  } else if (phase === 'terminate') {
    scenario = 'shutdown'
    void host.requestDecision(lookup('restart'))
    parentPort.postMessage({ kind: 'parked', retained: owner.retained() })
    return
  } else {
    assert.equal(inspect().revision, 2)
    assert.equal(count('confirmation'), 0)
    assert.equal(count('config'), 2)
    assert.equal(owner.retained(), 0)
    scenario = 'approve'
    assert.deepEqual(await host.requestDecision(lookup('restart')), {
      status: 'committed',
      committedRevision: 3,
      headRevision: 3
    })
    assert.equal(latest().receipt.revision, 3)
    assert.equal(count('confirmation'), 0)
    assert.equal(count('draft'), 0)
    assert.equal(count('config'), 3)
    await recover(lookup('restart'), 3)
    assert.equal(
      sql((db) => db.prepare('PRAGMA integrity_check').get().integrity_check),
      'ok'
    )
    assert.equal(
      receipts.transaction((db) => db.prepare('PRAGMA integrity_check').get().integrity_check),
      'ok'
    )
  }
  const retained = owner.retained()
  assert.equal(retained, 0)
  owner.close()
  receipts.close()
  parentPort.postMessage({ kind: 'done', retained, events })
  parentPort.close()
}
