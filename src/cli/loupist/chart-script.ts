import { createReadStream } from 'node:fs'
import { resolve } from 'node:path'
import { rawInput } from '../../shared/loupist/input'
import { scriptSourceBytes } from '../../shared/chart-script/schema'
import { RuntimeClientError } from '../runtime/connection/types'
import { readStdin } from './input'

function invalid(message: string): never {
  throw new RuntimeClientError('invalid_argument', message)
}

async function readSource(cwd: string, file?: string) {
  if (file && file !== '-') {
    try {
      const bytes = await rawInput(createReadStream(resolve(cwd, file)), scriptSourceBytes)
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    } catch {
      invalid('Use a readable UTF-8 Chart Script file of at most 32 KiB.')
    }
  }
  for await (const text of readStdin('source', scriptSourceBytes)) {
    return text
  }
  return invalid('Pipe Chart Script source to stdin or specify --file.')
}

async function fixture() {
  for await (const text of readStdin('json', 2 * 1024 * 1024)) {
    try {
      const fields: unknown = JSON.parse(text)
      if (fields && typeof fields === 'object' && 'bars' in fields && !('action' in fields)) {
        return fields
      }
    } catch {
      invalid('Invalid Chart Script test JSON.')
    }
  }
  return invalid('Pipe a JSON fixture with source and bars, or use --object to test chart history.')
}

export async function scriptInput(
  name: string,
  cwd: string,
  flag: (key: string) => string | undefined,
  field: (key: string) => unknown
) {
  const action = name.replace(' ', '-')
  const slug = flag('slug')
  const id = flag('id')
  const file = flag('file')
  const versionHash = flag('version-hash')
  const expectedHash = flag('expected-hash')
  const params = field('params')
  const object = flag('object')
  switch (action) {
    case 'script-list':
      return { action }
    case 'script-history':
      return { action, slug }
    case 'script-restore':
      return { action, slug, versionHash, expectedHash }
    case 'script-get':
      if (id && versionHash) {
        invalid('Use --version-hash with --slug only.')
      }
      if (id && !object) {
        invalid('Use --object with --id to read an attached script.')
      }
      if (!!id === !!slug) {
        invalid('Specify either --slug or --object with --id.')
      }
      return { action, slug, id, versionHash }
    case 'script-delete':
      return { action, slug, expectedHash }
    case 'script-put':
      return { action, slug, expectedHash, source: await readSource(cwd, file) }
    case 'script-check':
      return { action, params, source: await readSource(cwd, file) }
    case 'script-preview':
    case 'script-test': {
      const tail = flag('tail') === undefined ? undefined : Number(flag('tail'))
      if (file && slug) {
        invalid('Choose either --slug or --file.')
      }
      if (action === 'script-test' && !object) {
        if (file === '-') {
          invalid('Stdin contains the fixture. Include source in its JSON or use a script file.')
        }
        const data = await fixture()
        if ((file || slug) && ('slug' in data || 'source' in data)) {
          invalid('Specify the script in the fixture or on the command line only once.')
        }
        const fields = {
          ...data,
          action,
          ...(slug ? { slug } : {}),
          ...(file ? { source: await readSource(cwd, file) } : {})
        }
        return {
          ...fields,
          ...(params !== undefined ? { params } : {}),
          ...(tail !== undefined ? { tail } : {})
        }
      }
      return { action, slug, params, tail, source: slug ? undefined : await readSource(cwd, file) }
    }
    case 'script-attach':
    case 'script-revise': {
      const layoutRevision = Number(flag('expected-layout'))
      const preview = flag('preview')
      const patch = { params, styles: field('styles') }
      return {
        action,
        slug,
        expectedHash,
        layoutRevision,
        preview,
        patch,
        ...(action === 'script-revise' ? { id, source: await readSource(cwd, file) } : {})
      }
    }
    default:
      return invalid('Unknown Chart Script command.')
  }
}

export function checkScriptResult(receipt: unknown) {
  if (!receipt || typeof receipt !== 'object' || !('ok' in receipt) || receipt.ok !== false) {
    return
  }
  const d = 'diagnostic' in receipt ? receipt.diagnostic : undefined
  const message =
    d &&
    typeof d === 'object' &&
    'line' in d &&
    typeof d.line === 'number' &&
    'col' in d &&
    typeof d.col === 'number' &&
    'message' in d &&
    typeof d.message === 'string' &&
    'code' in d &&
    typeof d.code === 'string'
      ? `${d.code} at ${d.line}:${d.col} · ${d.message}`
      : 'Chart Script failed.'
  throw new RuntimeClientError('invalid_argument', message, receipt)
}
