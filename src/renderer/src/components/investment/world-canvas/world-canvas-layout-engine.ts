import dagre from '@dagrejs/dagre'
import Graph from 'graphology'
import forceAtlas2 from 'graphology-layout-forceatlas2'
import {
  computePresetLayout,
  type WorldLayoutNodeInput,
  type WorldLayoutPositions,
  type WorldLayoutRequest
} from './world-canvas-layout-protocol'

/** Computes deterministic, non-overlapping node coordinates for the requested graph topology. */
export function computeWorldLayout(request: WorldLayoutRequest): WorldLayoutPositions {
  const { algorithm, nodes, edges } = request
  if (nodes.length === 0) {
    return {}
  }
  if (nodes.length === 1) {
    return { [nodes[0].id]: { x: 0, y: 0 } }
  }
  const positions =
    algorithm === 'dagre' ? runDagreLayout(nodes, edges) : runForceAtlas2Layout(nodes, edges)
  return centerPositions(positions)
}

function runDagreLayout(
  nodes: readonly WorldLayoutNodeInput[],
  edges: WorldLayoutRequest['edges']
): WorldLayoutPositions {
  const g = new dagre.graphlib.Graph({ multigraph: false, compound: false })
  g.setGraph({ rankdir: 'LR', nodesep: 44, ranksep: 96, marginx: 24, marginy: 24 })
  g.setDefaultEdgeLabel(() => ({}))

  const nodeIds = new Set<string>()
  for (const node of nodes) {
    nodeIds.add(node.id)
    g.setNode(node.id, { width: node.width, height: node.height })
  }
  const edgeWeights = new Map<string, { from: string; to: string; weight: number }>()
  for (const edge of edges) {
    if (edge.from === edge.to || !nodeIds.has(edge.from) || !nodeIds.has(edge.to)) {
      continue
    }
    const key = `${edge.from}\0${edge.to}`
    const prev = edgeWeights.get(key)
    if (!prev || edge.weight > prev.weight) {
      edgeWeights.set(key, { from: edge.from, to: edge.to, weight: edge.weight })
    }
  }
  for (const edge of edgeWeights.values()) {
    g.setEdge(edge.from, edge.to, { weight: Math.max(1, edge.weight) })
  }
  dagre.layout(g)

  const positions: WorldLayoutPositions = {}
  for (const node of nodes) {
    const placed = g.node(node.id)
    positions[node.id] = {
      x: Number.isFinite(placed?.x) ? placed.x : 0,
      y: Number.isFinite(placed?.y) ? placed.y : 0
    }
  }
  return positions
}

function runForceAtlas2Layout(
  nodes: readonly WorldLayoutNodeInput[],
  edges: WorldLayoutRequest['edges']
): WorldLayoutPositions {
  // ForceAtlas2 scatters disconnected communities far beyond a readable fit.
  if (nodes.every((n) => n.kind === 'supernode') && edges.length * 2 < nodes.length) {
    const connected = new Set(edges.flatMap(({ from, to }) => [from, to]))
    const ordered = [...nodes].sort(
      (a, b) => Number(connected.has(b.id)) - Number(connected.has(a.id))
    )
    const cols = Math.max(1, Math.round(Math.sqrt(nodes.length * 0.8)))
    const width = Math.max(...nodes.map((n) => n.width)) + 36
    const height = Math.max(...nodes.map((n) => n.height)) + 24
    return Object.fromEntries(
      ordered.map((node, i) => [
        node.id,
        { x: (i % cols) * width, y: Math.floor(i / cols) * height }
      ])
    )
  }
  const seeded = computePresetLayout(nodes, edges, 'forceatlas2')
  const graph = new Graph({ multi: true, type: 'directed', allowSelfLoops: false })
  const nodeById = new Map<string, WorldLayoutNodeInput>()
  for (const node of nodes) {
    nodeById.set(node.id, node)
    const seed = seeded[node.id] ?? { x: 0, y: 0 }
    graph.addNode(node.id, {
      x: seed.x,
      y: seed.y,
      size: Math.max(node.width, node.height) / 14
    })
  }
  for (const edge of edges) {
    if (edge.from !== edge.to && nodeById.has(edge.from) && nodeById.has(edge.to)) {
      graph.addEdge(edge.from, edge.to, { weight: Math.max(1, edge.weight) })
    }
  }

  const inferred = forceAtlas2.inferSettings(graph)
  const iterations = nodes.length > 90 ? 60 : 90
  forceAtlas2.assign(graph, {
    iterations,
    getEdgeWeight: 'weight',
    settings: {
      ...inferred,
      gravity: 0.55,
      scalingRatio: Math.max(inferred.scalingRatio ?? 10, 18),
      strongGravityMode: false,
      barnesHutOptimize: nodes.length > 48,
      adjustSizes: true
    }
  })

  const positions: WorldLayoutPositions = {}
  for (const node of nodes) {
    const x = Number(graph.getNodeAttribute(node.id, 'x'))
    const y = Number(graph.getNodeAttribute(node.id, 'y'))
    const fallback = seeded[node.id] ?? { x: 0, y: 0 }
    positions[node.id] = {
      x: Number.isFinite(x) ? x : fallback.x,
      y: Number.isFinite(y) ? y : fallback.y
    }
  }

  // Spread compactly if ForceAtlas2 collapsed small clusters tighter than card dimensions.
  const scaleFactor = nodes.length <= 24 ? 1.35 : 1.15
  for (const node of nodes) {
    positions[node.id].x *= scaleFactor
    positions[node.id].y *= scaleFactor
  }
  resolveCardOverlaps(nodes, positions)
  return positions
}

function resolveCardOverlaps(
  nodes: readonly WorldLayoutNodeInput[],
  positions: WorldLayoutPositions
): void {
  const gutterX = 28
  const gutterY = 24
  const sorted = [...nodes].sort((a, b) => a.id.localeCompare(b.id))
  for (let pass = 0; pass < 8; pass += 1) {
    let moved = false
    for (let i = 0; i < sorted.length; i += 1) {
      const a = sorted[i]
      const posA = positions[a.id]
      for (let j = i + 1; j < sorted.length; j += 1) {
        const b = sorted[j]
        const posB = positions[b.id]
        const dx = posB.x - posA.x
        const dy = posB.y - posA.y
        const minDx = (a.width + b.width) / 2 + gutterX
        const minDy = (a.height + b.height) / 2 + gutterY
        const overlapX = minDx - Math.abs(dx)
        const overlapY = minDy - Math.abs(dy)
        if (overlapX > 0 && overlapY > 0) {
          moved = true
          if (overlapX < overlapY) {
            const sign = dx === 0 ? (i % 2 === 0 ? 1 : -1) : Math.sign(dx)
            const shift = overlapX / 2 + 1
            posA.x -= sign * shift
            posB.x += sign * shift
          } else {
            const sign = dy === 0 ? (j % 2 === 0 ? 1 : -1) : Math.sign(dy)
            const shift = overlapY / 2 + 1
            posA.y -= sign * shift
            posB.y += sign * shift
          }
        }
      }
    }
    if (!moved) {
      break
    }
  }
}

function centerPositions(positions: WorldLayoutPositions): WorldLayoutPositions {
  const entries = Object.entries(positions)
  if (entries.length === 0) {
    return positions
  }
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const [, pos] of entries) {
    if (pos.x < minX) {
      minX = pos.x
    }
    if (pos.x > maxX) {
      maxX = pos.x
    }
    if (pos.y < minY) {
      minY = pos.y
    }
    if (pos.y > maxY) {
      maxY = pos.y
    }
  }
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  const centered: WorldLayoutPositions = {}
  for (const [id, pos] of entries) {
    centered[id] = { x: pos.x - cx, y: pos.y - cy }
  }
  return centered
}
