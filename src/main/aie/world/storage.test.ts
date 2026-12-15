import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, test } from 'vitest'
import { connect } from '../../loupist/storage/database'
import Database from '../../sqlite/sync-database'

test('a journal snapshot reads committed data while a peer holds the WAL writer', async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'loupist-snapshot-')))
  const initial = await connect(directory)
  try {
    initial.run({
      id: 0,
      op: 'write',
      family: 'journal',
      scope: 'journal',
      expected: 0,
      body: Buffer.from('committed')
    })
    const writer = new Database(join(directory, 'loupist.sqlite'))
    try {
      writer.exec("BEGIN IMMEDIATE; UPDATE records SET body=x'ff'")
      const reader = await connect(directory, 'journal')
      try {
        expect(reader.withJournalSnapshot('journal', (bytes) => bytes?.toString())).toBe(
          'committed'
        )
      } finally {
        reader.close()
      }
    } finally {
      writer.close()
    }
  } finally {
    initial.close()
    await rm(directory, { recursive: true, force: true })
  }
})
