import type { Book, BookInfo, PortfolioCommit } from '../../../shared/loupist/portfolio'
import type { PortfolioFrame, Position } from '../../../shared/rpc-contract/loupist-params'
import { requireThat } from '../contract'

type InverseDelta = { drop: string[]; restore: [number, Position][] }

export function inverse({ positions, ...head }: Book, frame: PortfolioFrame | undefined) {
  // Preserve a full checkpoint at the boundary with unversioned project history.
  if (frame?.kind !== 'delta' || head.undoRevision === undefined) {
    return { ...head, positions }
  }
  const drop = frame.upserts.map((row) => row.positionId)
  const touched = new Set([...drop, ...frame.removed])
  const restore: InverseDelta['restore'] = []
  positions.forEach((row, index) => {
    if (touched.has(row.positionId)) {
      restore.push([index, row])
    }
  })
  return { ...head, delta: { drop, restore } }
}

function restorePositions(current: Book | undefined, delta: InverseDelta) {
  requireThat(current, 'corrupt')
  const drop = new Set(delta.drop)
  const positions = current.positions.filter((row) => !drop.has(row.positionId))
  for (const [index, row] of delta.restore) {
    requireThat(index <= positions.length, 'corrupt')
    positions.splice(index, 0, row)
  }
  return positions
}

export function describe(
  prior: Book,
  { positions, ...head }: Book,
  action: PortfolioCommit['action'],
  requestId: string
): PortfolioCommit {
  const before = new Map(prior.positions.map((row) => [row.positionId, row]))
  let upserts = 0
  for (const row of positions) {
    const old = before.get(row.positionId)
    if (old !== row && JSON.stringify(old) !== JSON.stringify(row)) {
      upserts++
    }
    before.delete(row.positionId)
  }
  return {
    ...head,
    action,
    requestId,
    upserts,
    removed: before.size,
    ...(action === 'undo' ? { revertedRevision: prior.undoRevision ?? prior.revision } : {})
  }
}

type Before = (Book | (BookInfo & { delta: InverseDelta })) & { change?: PortfolioCommit }

export function previousBook(
  name: string,
  { change: _change, ...stored }: Before,
  current?: Book
): Book {
  const book = 'delta' in stored ? restore(stored, current) : stored
  return { ...book, name: book.name ?? book.book, mode: book.mode ?? 'live', book: name }
}

function restore({ delta, ...head }: BookInfo & { delta: InverseDelta }, current?: Book): Book {
  return { ...head, positions: restorePositions(current, delta) }
}
