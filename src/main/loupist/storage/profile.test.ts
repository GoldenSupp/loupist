import { knowledgeHub } from '../knowledge/hub'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { unlinkSync } from 'node:fs'
import { mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, toNamespacedPath } from 'node:path'
import { Worker } from 'node:worker_threads'
import { build } from 'esbuild'
import { localPrograms } from '../programs'
import * as processHost from '../program-process'
import { ProgramParams } from '../../../shared/rpc-contract/program-params'
import { beforeAll, afterAll, expect, it, vi } from 'vitest'
import {
  resetWindowsSecurityLoadForTests,
  setWindowsSecurityForTests
} from '../../../shared/secure-storage/windows-security-addon'
import { createFakeWindowsSecurity } from '../../../shared/secure-storage/windows-security-addon.test-fixture'
import { connect } from './database'
import { profileStorage, retireStorage } from './client'
import { getActiveRpcCaller, runWithActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import { ChartStore } from '../../aie/chart-store'
import { portfolio } from '../portfolio/books'
import { pinScript, supervise, verifyScript } from '../portfolio/feed'
import {
  KnowledgeParams,
  PortfolioParams,
  portfolioFrame
} from '../../../shared/rpc-contract/loupist-params'

let root: string
const live = () => true
const scope = 'b'.repeat(64)
const selector = 'id:folder:synthetic'
const auth = { current: live, signal: new AbortController().signal }
const notify = () => {}
beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'loupist-profile-')))
  await build({
    entryPoints: {
      worker: join(__dirname, 'loupist-worker-entry.ts'),
      database: join(__dirname, 'database.ts')
    },
    outdir: root,
    outExtension: { '.js': '.cjs' },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    logLevel: 'silent'
  })
})
afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})
function open(directory: string) {
  return profileStorage(
    directory,
    () => new Worker(join(root, 'worker.cjs'), { workerData: { directory } })
  )
}

it('checks writes under the submitting caller even when a CLI read started the worker', async () => {
  const directory = await mkdtemp(join(root, 'caller-'))
  const storage = open(directory)
  const row = { family: 'views' as const, scope }
  try {
    await runWithActiveRpcCaller({ kind: 'local-cli' }, () => storage.read(row, live))
    await runWithActiveRpcCaller({ kind: 'desktop' }, () =>
      storage.write(row, 0, Buffer.from('desktop'), () => getActiveRpcCaller()?.kind === 'desktop')
    )
    expect((await storage.read(row, live)).body?.toString()).toBe('desktop')
  } finally {
    await retireStorage(directory)
  }
})

it('rejects an insecure Windows sidecar but hardens a WAL recreated during connect', async () => {
  const directory = await mkdtemp(join(root, 'acl-'))
  const journal = join(directory, 'loupist.sqlite-journal')
  const wal = join(directory, 'loupist.sqlite-wal')
  const initial = await connect(directory)
  initial.close()
  await writeFile(journal, '')
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
  const security = createFakeWindowsSecurity()
  security.failing.add(journal)
  let vanished = false
  try {
    Object.defineProperty(process, 'platform', { configurable: true, value: 'win32' })
    setWindowsSecurityForTests({
      ...security,
      getDaclAces(path) {
        if (path === toNamespacedPath(wal) && !vanished) {
          vanished = true
          unlinkSync(path)
          throw Object.assign(new Error('WAL disappeared'), { code: 'ENOENT' })
        }
        return security.getDaclAces(path)
      }
    })
    await expect(connect(directory)).rejects.toThrow('Unsupported or damaged database')
    await rm(journal)
    await writeFile(wal, '')
    const db = await connect(directory)
    db.close()
    expect(vanished).toBe(true)
    expect(security.dacls.has(wal)).toBe(true)
  } finally {
    resetWindowsSecurityLoadForTests()
    Object.defineProperty(process, 'platform', platform)
  }
})

it('preserves both workers’ writes across concurrent first open and last WAL close', async () => {
  const source = `
    const { parentPort, workerData } = require('node:worker_threads')
    const { connect } = require(workerData.database)
    parentPort.on('message', async directory => {
      const row = { id: 1, scope: 'shared', family: workerData.family }
      const writer = await connect(directory)
      try {
        writer.run({ ...row, op: 'write', expected: 0, body: Buffer.from(row.family) })
      } finally {
        writer.close()
      }
      const reader = await connect(directory)
      let body
      try {
        body = reader.run({ ...row, op: 'read' }).row.body
      } finally {
        reader.close()
      }
      parentPort.postMessage(Buffer.from(body).toString())
    })
  `
  const workers = ['watch', 'journal'].map(
    (family) =>
      new Worker(source, {
        eval: true,
        workerData: { database: join(root, 'database.cjs'), family }
      })
  )
  try {
    for (let round = 0; round < 25; round++) {
      const directory = await mkdtemp(join(root, 'shared-'))
      const rows = await Promise.all(
        workers.map(async (worker) => {
          const reply = once(worker, 'message')
          worker.postMessage(directory)
          return (await reply)[0]
        })
      )
      expect(rows).toEqual(['watch', 'journal'])
    }
  } finally {
    await Promise.all(workers.map((worker) => worker.terminate()))
  }
})
it('rejects external scripts in commands, shell lines and later arguments before approval', async () => {
  const cwd = await mkdtemp(join(root, 'boundary-'))
  const outside = join(root, 'outside.js')
  const script = join(root, 'run.sh')
  await writeFile(outside, 'console.log(1)')
  await writeFile(script, '#!/bin/sh\nexit 0')
  await writeFile(join(cwd, 'ok.js'), 'console.log(2)')
  const sibling = await mkdtemp(join(root, 'sibling-'))
  await symlink(root, join(cwd, 'escape'), 'junction')
  await symlink(sibling, join(cwd, 'link'), 'junction')
  const owner = { scope, cwd, current: live, workspace: selector }
  const programs = localPrograms(open(cwd), notify, async () => true)
  const definition = {
    name: 'test',
    kind: 'daemon' as const,
    command: 'node',
    args: ['ok.js'],
    cwd: '.'
  }
  try {
    const [{ id, revision }] = await programs.request(owner, {
      selector,
      program: 'register',
      definition
    })
    for (const changes of [
      { args: ['../outside.js'] },
      { args: ['ok.js', outside] },
      { args: ['ok.js', 'escape/outside.js'] },
      ...(process.platform === 'win32' ? [] : [{ args: ['link/../outside.js'] }]),
      { command: '../run.sh', args: [] },
      { command: script, args: [] },
      { command: 'sh', args: ['-c', '--', 'node ../outside.js'] },
      { command: 'sh', args: ['-c', '-e', 'node ../outside.js'] },
      { command: 'sh', args: ['-c', 'echo `node ../outside.js`'] },
      { command: 'sh', args: ['-c', 'echo "`node ../outside.js`"'] },
      { command: 'cmd', args: ['/k', 'node ../outside.js'] },
      { command: 'env', args: ['sh', '-c', 'node ok.js&&node\t../outside.js; true'] }
    ]) {
      await expect(
        programs.request(owner, {
          selector,
          program: 'register',
          definition: { ...definition, ...changes }
        })
      ).rejects.toThrow('invalid_script')
      await expect(
        programs.request(owner, {
          selector,
          program: 'edit',
          id,
          expectedRevision: revision,
          changes
        })
      ).rejects.toThrow('invalid_script')
      await expect(
        processHost.programTarget(cwd, { ...definition, ...changes }, true)
      ).rejects.toThrow('invalid_script')
    }
  } finally {
    await programs.close()
    await retireStorage(cwd)
  }
})

it('disarms shell schedules when any referenced script changes', async () => {
  const cwd = await mkdtemp(join(root, 'shell-'))
  const owner = { scope, cwd, current: live, workspace: selector }
  const programs = localPrograms(open(cwd), notify, async () => true)
  const script = join(cwd, 'collector.js')
  await writeFile(script, 'console.log(1)')
  await writeFile(join(cwd, 'first.js'), 'console.log(0)')
  try {
    for (const [command, ...args] of [
      ['sh', '-c', 'node collector.js; echo ok'],
      ['sh', '-c', '--', 'node collector.js'],
      ['sh', '-c', '-e', 'node collector.js'],
      ['sh', '-c', 'echo `node collector.js`'],
      ['cmd.exe', '/k', 'node collector.js'],
      ['env', 'sh', '-c', 'node first.js&&node collector.js&&true'],
      ['bash', '-lc', 'node\tcollector.js'],
      ['cmd.exe', '/c', 'node collector.js||echo failed'],
      ['pwsh', '-Command', 'node "collector.js"|echo ok'],
      ['sh', '-c', 'true\nnode collector.js>out']
    ]) {
      const [{ id, revision }] = await programs.request(owner, {
        selector,
        program: 'register',
        definition: { name: command, command, args, kind: 'scheduled', schedule: '1h', cwd: '.' }
      })
      await programs.control(owner, { selector, program: 'start', id, revision }, notify)
    }
    await writeFile(script, 'console.log(2)')
    await programs.tick(Date.UTC(2100, 0, 1))
    for (const row of await programs.request(owner, { selector, program: 'list' })) {
      expect(row).toMatchObject({ status: 'modified', next: undefined })
      expect(row.last).toBeUndefined()
    }
  } finally {
    await programs.close()
    await retireStorage(cwd)
  }
})

it('records failed cleanup, releases the child and allows another start and shutdown', async () => {
  const cwd = await mkdtemp(join(root, 'cleanup-'))
  const owner = { scope, cwd, current: live, workspace: selector }
  const programs = localPrograms(open(cwd), notify, async () => true)
  const launch = processHost.launch
  const fault = vi.spyOn(processHost, 'launch').mockImplementationOnce((p, directory) => {
    const child = launch(p, directory)
    return {
      ...child,
      done: child.done.then(() => {
        throw new Error('termination_failed')
      }),
      stop: async () => false
    }
  })
  try {
    const [{ id, revision }] = await programs.request(owner, {
      selector,
      program: 'register',
      definition: {
        name: 'test',
        command: process.execPath,
        args: ['-e', 'console.log("done")'],
        kind: 'daemon',
        cwd: '.'
      }
    })
    const start = { selector, program: 'start', id, revision } as const
    await programs.control(owner, start, notify)
    await vi.waitFor(async () => {
      const [row] = await programs.request(owner, { selector, program: 'logs', id })
      expect(row).toMatchObject({
        status: 'error',
        next: undefined,
        last: { exitCode: 0, log: 'done\n' }
      })
    })
    await programs.control(owner, { ...start, program: 'stop' }, notify)
    const [again] = await programs.control(owner, start, notify)
    expect(again.status).toBe('running')
  } finally {
    fault.mockRestore()
    await programs.close()
    await retireStorage(cwd)
  }
})

it('joins descendants on natural root exit and accepts a subsequent stop', async () => {
  const cwd = await mkdtemp(join(root, 'exited-'))
  const child = processHost.launch(
    {
      name: 'test',
      kind: 'daemon',
      cwd: '.',
      command: process.execPath,
      args: [
        '-e',
        `
      const sub = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(()=>{},30000)'], {stdio:'ignore'})
      console.log(sub.pid)
      sub.unref()
    `
      ]
    },
    cwd
  )
  await child.done
  expect(await child.stop()).toBe(true)
  const pid = Number(child.snapshot(true).log)
  expect(pid).toBeGreaterThan(0)
  await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow())
})

it('arms only reviewed versions, pins scheduled code and keeps bounded tails across a cold profile restart', async () => {
  const cwd = await mkdtemp(join(root, 'programs-'))
  const owner = { scope, cwd, current: live, workspace: selector }
  let programs = localPrograms(open(cwd), notify, async () => true)
  const path = join(cwd, 'collector.cjs')
  await writeFile(path, "console.log('한'.repeat(20000)+' API_KEY=synthetic-secret done')")
  try {
    const definition = {
      name: 'collector',
      command: process.execPath,
      args: ['collector.cjs'],
      kind: 'scheduled',
      schedule: '*/5 * * * *',
      cwd: '.'
    } as const
    const request = ProgramParams.parse({ selector, program: 'register', definition })
    expect(ProgramParams.safeParse({ selector, program: 'start' }).success).toBe(false)
    await expect(
      programs.request(
        owner,
        ProgramParams.parse({
          selector,
          program: 'register',
          definition: { ...definition, cwd: '..' }
        })
      )
    ).rejects.toThrow('invalid_directory')
    const [draft] = await programs.request(owner, request)
    expect(await open(cwd).programWorkspaces(live)).toEqual([selector])
    expect(draft.status).toBe('stopped')
    const { id, revision } = draft
    const start = { selector, program: 'start', id, revision } as const
    const read = async () => (await programs.request(owner, { selector, program: 'logs', id }))[0]
    await programs.tick(Date.UTC(2100, 0, 1))
    expect((await read()).last).toBeUndefined()
    expect(
      await programs.request({ ...owner, scope: 'c'.repeat(64) }, { selector, program: 'list' })
    ).toEqual([])
    const [armed] = await programs.control(owner, start, notify)
    await programs.tick(armed.next)
    await vi.waitFor(async () => expect((await read()).last?.exitCode).toBe(0), { timeout: 5000 })
    const last = (await read()).last!
    expect(Buffer.byteLength(last.log)).toBeLessThanOrEqual(16384)
    expect(last.log.endsWith('API_KEY=[redacted] done\n')).toBe(true)
    await writeFile(path, 'process.exit(99)')
    await programs.tick((await read()).next)
    expect((await read()).status).toBe('modified')
    await programs.control(owner, start, notify)
    const [edited] = await programs.request(owner, {
      selector,
      program: 'edit',
      expectedRevision: revision,
      id,
      changes: { name: 'revised' }
    })
    expect(edited.status).toBe('stopped')
    await expect(programs.control(owner, start, notify)).rejects.toThrow('stale')
    await programs.control(owner, { ...start, revision: edited.revision }, notify)
    await programs.tick((await read()).next)
    await vi.waitFor(async () => expect((await read()).last?.exitCode).toBe(99), { timeout: 5000 })
    await programs.close()
    await retireStorage(cwd)
    programs = localPrograms(open(cwd), notify, async () => true)
    expect(await read()).toMatchObject({ name: 'revised', last: { exitCode: 99 }, next: undefined })
  } finally {
    await programs.close()
    await retireStorage(cwd)
  }
})

it.each(['stop', 'edit', 'remove', 'close'])('joins the daemon tree on %s', async (action) => {
  const cwd = await mkdtemp(join(root, 'daemon-'))
  const owner = { scope, cwd, current: live, workspace: selector }
  const programs = localPrograms(open(cwd), notify, async () => true)
  await writeFile(
    join(cwd, 'daemon.cjs'),
    `
    const child=require('node:child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'])
    child.on('spawn',()=>console.error(JSON.stringify([process.pid,child.pid])))
    setInterval(()=>{},1000)
  `
  )
  try {
    const [{ id, revision }] = await programs.request(owner, {
      selector,
      program: 'register',
      definition: {
        name: 'stream',
        kind: 'daemon',
        cwd: '.',
        command: process.execPath,
        args: ['daemon.cjs']
      }
    })
    await programs.control(owner, { selector, program: 'start', id, revision }, notify)
    const stale = randomUUID()
    await expect(
      programs.control(owner, { selector, program: 'stop', id, revision: stale }, notify)
    ).rejects.toThrow('stale')
    await expect(
      programs.request(owner, {
        selector,
        program: 'edit',
        id,
        expectedRevision: stale,
        changes: { name: 'bad' }
      })
    ).rejects.toThrow('stale')
    await expect(
      programs.request(owner, { selector, program: 'remove', id, expectedRevision: stale })
    ).rejects.toThrow('stale')
    const pids = await vi.waitFor(
      async () => {
        const [row] = await programs.request(owner, { selector, program: 'logs', id })
        const ids: number[] = JSON.parse(row.last!.log)
        expect(ids).toHaveLength(2)
        return ids
      },
      { timeout: 5000 }
    )
    if (action === 'stop') {
      await programs.control(owner, { selector, program: 'stop', id, revision }, notify)
    } else if (action === 'edit') {
      const [edited] = await programs.request(owner, {
        selector,
        program: 'edit',
        expectedRevision: revision,
        id,
        changes: { kind: 'scheduled', schedule: '2m' }
      })
      expect(edited.status).toBe('stopped')
    } else if (action === 'remove') {
      await programs.request(owner, { selector, program: 'remove', id, expectedRevision: revision })
    } else {
      await programs.close()
    }
    for (const pid of pids) {
      await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow())
    }
  } finally {
    await programs.close()
    await retireStorage(cwd)
  }
})

const row = (positionId: string, value = '2.50') => ({
  positionId,
  name: 'Example',
  unit: 'shares',
  quantity: { value, scale: 2 }
})
const first = {
  schema: 'portfolio.v1',
  book: 'demo',
  stream: 'prices',
  seq: 1,
  observedUs: 42,
  baseRevision: 0,
  kind: 'snapshot',
  complete: true,
  holdings: [row('a'), row('b')]
}
it('requires review for an entire untrusted batch and fences retries, feed writes and restart', async () => {
  const directory = await mkdtemp(join(root, 'books-'))
  try {
    const storage = open(directory)
    const run = (action: string, fields: object = {}, review = false) =>
      portfolio(
        storage,
        scope,
        PortfolioParams.parse({ selector, requestId: randomUUID(), action, ...fields }),
        { ...auth, review },
        notify
      )
    const proposed = await run('propose', { frame: first })
    if (!('proposalId' in proposed)) {
      throw new Error('missing proposal')
    }
    const apply = { proposalId: proposed.proposalId, expectedRevision: 0 }
    expect(await run('apply', apply)).toMatchObject({ status: 'approval_required' })
    expect(await run('list')).toMatchObject({ books: [] })
    expect(await run('apply', apply, true)).toMatchObject({ status: 'committed', revision: 1 })
    const frame = {
      schema: 'portfolio.v1',
      book: 'demo',
      stream: 'prices',
      kind: 'delta',
      baseRevision: 1,
      seq: 2,
      observedUs: 43,
      upserts: [row('a', '3.50')],
      removed: ['missing']
    }
    await expect(run('ingest', { frame })).rejects.toThrow('unknown_position')
    const delta = portfolioFrame.parse({ ...frame, removed: [] })
    const draft = await run('ingest', { frame: delta })
    if (!('proposalId' in draft)) {
      throw new Error('missing proposal')
    }
    expect(await run('discard', { proposalId: draft.proposalId })).toMatchObject({
      status: 'discarded'
    })
    expect(
      PortfolioParams.safeParse({
        selector,
        action: 'stream',
        frame: delta,
        requestId: 'x',
        reviewed: true
      }).success
    ).toBe(false)
    const input = { selector, action: 'stream' as const, requestId: 'next', frame: delta }
    const script = join(directory, 'sync.mjs')
    await writeFile(script, `console.log(JSON.stringify(${JSON.stringify(delta)}))`)
    const pin = await pinScript(script, directory)
    let delivered = false
    await supervise(pin, auth.signal, async (value) => {
      const receipt = await portfolio(
        storage,
        scope,
        { ...input, frame: value },
        { ...auth, feed: { stream: 'prices', book: 'demo' } },
        notify
      )
      expect(receipt).toMatchObject({ status: 'committed', revision: 2 })
      delivered = true
      return false
    })
    expect(delivered).toBe(true)
    await writeFile(script, 'console.log(1)')
    await expect(verifyScript(pin)).rejects.toThrow('script_changed')
    await retireStorage(directory)
    const restarted = open(directory)
    expect(await portfolio(restarted, scope, input, auth, notify)).toMatchObject({
      status: 'committed',
      revision: 2
    })
    const list = { selector, requestId: 'next', action: 'list' as const }
    expect(await portfolio(restarted, scope, list, auth, notify)).toMatchObject({
      books: [{ revision: 2, positions: [row('a', '3.50'), row('b')] }],
      pending: []
    })
    expect(await portfolio(restarted, 'other', list, auth, notify)).toMatchObject({ books: [] })
  } finally {
    await retireStorage(directory)
  }
})
it('isolates pending approvals and commits exactly one concurrent review per book head', async () => {
  const directory = await mkdtemp(join(root, 'review-'))
  try {
    const storage = open(directory)
    const run = (workspace: string, fields: object) =>
      portfolio(
        storage,
        scope,
        PortfolioParams.parse({ selector, requestId: randomUUID(), ...fields }),
        { ...auth, workspace, review: true },
        notify
      )
    const proposal = await run('one', { action: 'propose', frame: first })
    if (!('proposalId' in proposal)) {
      throw new Error('missing proposal')
    }
    const apply = { action: 'apply', proposalId: proposal.proposalId, expectedRevision: 0 }
    expect(await run('two', { action: 'list' })).toMatchObject({ pending: [], books: [] })
    await expect(run('two', apply)).rejects.toThrow('unknown_proposal')
    const sibling = {
      action: 'propose',
      requestId: 'sibling',
      frame: { ...first, stream: 'sibling' }
    }
    await run('two', sibling)
    const attempts = await Promise.allSettled([run('one', apply), run('one', apply)])
    expect(attempts.filter((a) => a.status === 'fulfilled')).toHaveLength(1)
    expect(await run('one', { action: 'list' })).toMatchObject({
      cursor: 3,
      pending: [],
      books: [{ revision: 1, positions: [row('a'), row('b')] }]
    })
    expect(await run('two', { action: 'list', requestId: 'sibling' })).toMatchObject({
      pending: [],
      superseded: [{ reason: 'book_advanced', supersededBy: 1 }],
      receipt: { status: 'proposed', proposalStatus: 'superseded' }
    })
    expect(await run('two', sibling)).toMatchObject({ proposalStatus: 'superseded' })
    const undo = await run('one', { action: 'undo', book: 'demo', expectedRevision: 1 })
    if (!('proposalId' in undo)) {
      throw new Error('missing undo')
    }
    await run('one', { ...apply, proposalId: undo.proposalId, expectedRevision: 1 })
    expect(await run('one', { action: 'list' })).toMatchObject({
      cursor: 5,
      books: [{ revision: 2, positions: [], stale: true, observedUs: 0 }]
    })
    expect(
      portfolioFrame.safeParse({ ...first, observedUs: Number.MAX_SAFE_INTEGER }).success
    ).toBe(false)
    const stage = await run('one', {
      action: 'propose',
      frame: { ...first, stream: 'new', baseRevision: 2, observedUs: 1 }
    })
    expect(stage).toMatchObject({ status: 'proposed' })
    if ('proposalId' in stage) {
      expect(
        await run('one', { ...apply, expectedRevision: 2, proposalId: stage.proposalId })
      ).toMatchObject({ revision: 3, status: 'committed' })
    }
  } finally {
    await retireStorage(directory)
  }
})
it('imports a WAL chart with its live tail, exact citation and private records once', async () => {
  const directory = await mkdtemp(join(root, 'legacy-'))
  const chart = new ChartStore(join(directory, 'charts-v1.sqlite'))
  const request = { selector, objectId: 'A' }
  try {
    chart.run(
      scope,
      {
        ...request,
        command: { action: 'load', source: 'fixture', tf: '1m', bars: [{ timestamp: 0, close: 1 }] }
      },
      'user'
    )
    const citation = chart.run(
      scope,
      { ...request, command: { action: 'select', revision: 1, tf: '1m', from: 0, to: 0 } },
      'user'
    ).state!.selection!
    chart.run(
      scope,
      {
        ...request,
        command: {
          action: 'stream',
          streamId: 's',
          seq: 1,
          frames: [{ type: 'bar', bar: { timestamp: 0, close: 7 } }]
        }
      },
      'agent'
    )
    const storage = open(directory)
    const result = await storage.chart(
      scope,
      { ...request, command: { action: 'read-selection', revision: citation.id } },
      'user',
      live
    )
    expect(result.state).toMatchObject({
      revision: 1,
      bars: [{ close: 1 }],
      selection: { bars: [{ close: 1 }] }
    })
    const record = { family: 'journal' as const, scope }
    await storage.write(record, 0, Buffer.from('previous'), live)
    await expect(storage.write(record, 0, Buffer.from('replay'), live)).rejects.toThrow('conflict')
    await retireStorage(directory)
    const next = open(directory)
    expect((await next.read(record, live)).body?.toString()).toBe('previous')
  } finally {
    chart.close()
    await retireStorage(directory)
  }
})

it('keeps connector rank local to the workspace and rejects attribution from CLI callers', async () => {
  const directory = await mkdtemp(join(root, 'rank-'))
  const source = 'mcp:sample'
  const server = {
    id: 'sample',
    name: 'Sample',
    transport: 'http' as const,
    detail: '',
    remote: false,
    sharedProcess: false,
    agentsOff: [],
    workspaces: { later: true, on: [], off: [] }
  }
  const ports = {
    list: async () => [server],
    world: async () => 'ready' as const,
    setup: async () => {},
    builtin: async () => {},
    process: async () => {
      throw new Error('unexpected processing')
    }
  }
  const request = (action: string, params: object = {}, desktop = true, workspace = scope) => {
    const hub = knowledgeHub(open(directory), workspace, workspace, notify, scope)
    return hub.run(
      KnowledgeParams.parse({ selector, requestId: randomUUID(), action, ...params }),
      live,
      auth.signal,
      { ...ports, pick: desktop ? async () => undefined : undefined }
    )
  }
  try {
    await expect(request('setRank', { source, rank: 40 }, false)).rejects.toThrow(
      'desktop_required'
    )
    await expect(request('ingest', { input: '{}', source }, false)).rejects.toThrow(
      'desktop_required'
    )
    expect(() => request('setRank', { source, rank: 50 })).toThrow()
    await request('setRank', { source, rank: 40 })
    await retireStorage(directory)
    await expect(request('sources')).resolves.toMatchObject({
      sources: [{ id: 'builtin' }, { id: source, rank: 40 }]
    })
    await expect(request('sources', {}, true, 'c'.repeat(64))).resolves.toMatchObject({
      sources: [{ id: 'builtin' }, { id: source, rank: 30 }]
    })
  } finally {
    await retireStorage(directory)
  }
})

it('pins local module and package inputs but never treats indirect execution as a direct file', async () => {
  const cwd = await mkdtemp(join(root, 'indirect-'))
  const owner = { scope, cwd, workspace: selector, current: live }
  const programs = localPrograms(open(cwd), notify)
  try {
    for (const [command, args, file] of [
      ['python3', ['-m', 'collector'], 'collector.py'],
      ['npm', ['run', 'collect'], 'package.json']
    ] as const) {
      const path = join(cwd, file)
      const definition = {
        command,
        args: [...args],
        name: 'example',
        kind: 'scheduled' as const,
        schedule: '1h',
        cwd: '.'
      }
      await writeFile(path, 'one')
      const original = await processHost.programTarget(cwd, definition, true)
      expect(original.mutable).toBe(true)
      await writeFile(path, 'two')
      expect((await processHost.programTarget(cwd, definition, true)).digest).not.toBe(
        original.digest
      )
      const [{ id, revision }] = await programs.request(owner, {
        selector,
        program: 'register',
        definition
      })
      await expect(
        programs.control(owner, { selector, program: 'start', id, revision }, notify)
      ).rejects.toThrow('approval_required')
    }
  } finally {
    await programs.close()
    await retireStorage(cwd)
  }
})
