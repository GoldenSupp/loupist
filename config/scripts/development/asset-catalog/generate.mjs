import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { batches as recipe, jobs } from './recipe.mjs'

const source = 'https://api.openfigi.com/v3/mapping'
const fingerprint = '3625a531e76209cf9e1c30ad333ec4318a43e755e59cdefc6bd6261d6262f9ed'
const output = new URL('../../../../src/shared/asset-catalog/seed.generated.ts', import.meta.url)

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function readArchive(root) {
  const directory = join(root, 'batches')
  const files = readdirSync(directory).filter((name) => /\.(json|raw)$/.test(name))
  assert.equal(files.length, recipe.length * 2, 'Expected one receipt and raw body per batch')
  const receipts = recipe.map((_, i) => {
    const id = String(i + 1).padStart(3, '0')
    const receipt = JSON.parse(readFileSync(join(directory, `${id}.json`), 'utf8'))
    const raw = readFileSync(join(directory, `${id}.raw`))
    assert.equal(sha256(raw), receipt.responseSha256, `Raw response digest mismatch in ${id}`)
    assert.deepEqual(
      JSON.parse(raw.toString('utf8')),
      receipt.response,
      `Response mismatch in ${id}`
    )
    return receipt
  })
  const bytes = Buffer.from(JSON.stringify(receipts))
  const aggregate = join(root, 'batches.json')
  if (existsSync(aggregate)) {
    assert(bytes.equals(readFileSync(aggregate)), 'Aggregate differs from individual receipts')
  }
  return bytes
}

function checkFigi(id) {
  assert.equal(typeof id, 'string')
  assert.match(id, /^(?:BB|KK)G[0-9B-DF-HJ-NP-TV-Z]{8}[0-9]$/)
  let sum = 0
  for (let i = 0; i < 11; i++) {
    const value = Number.parseInt(id[i], 36) * (i % 2 === 0 ? 1 : 2)
    sum += Math.floor(value / 10) + (value % 10)
  }
  assert.equal((sum + Number(id[11])) % 10, 0, `Invalid FIGI checksum: ${id}`)
}

function checkResult(job, result) {
  const { request, securityType } = job
  assert.deepEqual(
    Object.keys(result),
    ['data'],
    'Expected a complete mapping without errors or warnings'
  )
  assert(Array.isArray(result.data) && result.data.length === 1, 'Missing or ambiguous mapping')
  const row = result.data[0]
  assert.equal(row.ticker, request.idValue)
  assert.equal(row.marketSector, request.marketSecDes)
  assert.equal(row.securityType, securityType)
  assert(typeof row.name === 'string' && row.name.trim())
  checkFigi(row.figi)
  if (securityType === 'Crypto') {
    assert.equal(row.name, job.name)
    assert.equal(row.securityType2, 'CRYPTO')
    assert.equal(row.securityDescription, null)
    assert.equal(row.compositeFIGI, null)
    assert.equal(row.shareClassFIGI, null)
  } else {
    const categories = {
      ETP: 'Mutual Fund',
      ADR: 'Depositary Receipt',
      'NY Reg Shrs': 'Depositary Receipt'
    }
    assert.equal(row.securityType2, categories[securityType] ?? securityType)
    assert.equal(row.securityDescription, row.ticker)
    checkFigi(row.compositeFIGI)
    checkFigi(row.shareClassFIGI)
    assert.notEqual(row.shareClassFIGI, row.figi)
    assert.notEqual(row.shareClassFIGI, row.compositeFIGI)
  }
  return row
}

function collect(batches) {
  assert(Array.isArray(batches) && batches.length === recipe.length)
  const rows = []
  const requests = new Set()
  const figis = new Set()
  const shareClasses = new Map()
  for (const [i, batch] of batches.entries()) {
    const { url, retrievedAt, request, response, requestSha256, responseSha256 } = batch
    assert.equal(url, source)
    assert.equal(new Date(retrievedAt).toISOString(), retrievedAt.replace(/Z$/, '.000Z'))
    const expected = recipe[i]
    assert.deepEqual(
      request,
      expected.map((job) => job.request)
    )
    assert(Array.isArray(response) && response.length === request.length)
    assert.equal(sha256(JSON.stringify(request)), requestSha256)
    assert.equal(sha256(JSON.stringify(response)), responseSha256)
    for (const [j, job] of expected.entries()) {
      const key = JSON.stringify(job.request)
      assert(!requests.has(key), `Duplicate request: ${key}`)
      requests.add(key)
      try {
        const row = checkResult(job, response[j])
        assert(!figis.has(row.figi), `Duplicate or conflicting FIGI: ${row.figi}`)
        figis.add(row.figi)
        if (job.request.exchCode === 'TT' && row.ticker === '2330') {
          assert.equal(row.exchCode, 'TT (Taiwan Stock Exchange)')
          console.warn(
            `Excluded batch ${i + 1} job ${j + 1}: 2330 expected TT, received ${row.exchCode}`
          )
          continue
        }
        assert.equal(row.exchCode, job.request.exchCode ?? null)
        if (row.compositeFIGI) {
          const previous = shareClasses.get(row.compositeFIGI)
          assert(
            !previous || previous === row.shareClassFIGI,
            'Conflicting share classes for composite'
          )
          shareClasses.set(row.compositeFIGI, row.shareClassFIGI)
        }
        rows.push({ ...row, retrievedAt })
      } catch (cause) {
        throw new Error(`Check batch ${i + 1} job ${j + 1}: ${key}`, { cause })
      }
    }
  }
  assert.equal(rows.length, jobs.length - 1)
  return rows
}

function render(rows, asOf) {
  const columns = [
    'figi',
    'name',
    'ticker',
    'exchCode',
    'marketSector',
    'securityType',
    'compositeFIGI',
    'shareClassFIGI',
    'retrievedAt'
  ]
  const fields = columns.map(
    (key) => `  ${key}: string${rows.some((row) => row[key] === null) ? ' | null' : ''}`
  )
  const lines = rows.map((row) => `  ${JSON.stringify(columns.map((key) => row[key]))}`)
  return `// Generated by config/scripts/development/asset-catalog/generate.mjs
// Source: OpenFIGI (Bloomberg), ${source}, as of ${asOf}
// Input SHA-256: ${fingerprint}

type SeedRow = readonly [
${fields.join(',\n')}
]

// prettier-ignore
export const seed: readonly SeedRow[] = [
${lines.join(',\n')}
]
`
}

function replaceSeed(artifact) {
  const directory = mkdtempSync(new URL('./.seed-', output))
  try {
    const staged = join(directory, 'seed.generated.ts')
    writeFileSync(staged, artifact, { flush: true })
    assert(readFileSync(staged, 'utf8') === artifact, 'Incomplete seed write')
    renameSync(staged, output)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

function main(input, mode, ...extra) {
  if (input === '--requests' && !mode) {
    for (const group of recipe) {
      console.log(JSON.stringify(group.map((job) => job.request)))
    }
    return
  }
  assert(
    input && [undefined, '--check', '--review'].includes(mode) && !extra.length,
    'Usage: node generate.mjs --requests | <archive> [--check | --review]'
  )
  const directory = statSync(input).isDirectory()
  assert(directory || mode !== '--review', 'Review requires individual receipts and raw responses')
  const bytes = directory ? readArchive(input) : readFileSync(input)
  const rows = collect(JSON.parse(bytes.toString('utf8')))
  const times = rows.map((row) => row.retrievedAt).sort()
  console.log(
    `${jobs.length} requests, ${rows.length} candidates, ${jobs.length - rows.length} excluded`
  )
  console.log(`${times[0]} to ${times.at(-1)}, input SHA-256 ${sha256(bytes)}`)
  if (mode === '--review') {
    return
  }
  assert.equal(sha256(bytes), fingerprint, 'Unreviewed snapshot')
  const artifact = render(rows, times.at(-1))
  if (mode === '--check') {
    assert(readFileSync(output, 'utf8') === artifact, 'Bundled seed differs from generated content')
  } else {
    replaceSeed(artifact)
  }
  console.log(`seed.generated.ts SHA-256 ${sha256(artifact)}`)
}

main(...process.argv.slice(2))
