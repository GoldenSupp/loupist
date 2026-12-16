import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Translate } from '@/i18n/use-translate'
import type { WorldPage } from '../../../../../shared/loupist/world-query'
import { WorldCanvasLayoutClient } from './world-canvas-layout-client'
import {
  chooseLayoutAlgorithm,
  computePresetLayout,
  layoutTopologySignature,
  type WorldLayoutPositions
} from './world-canvas-layout-protocol'
import { worldNodeRoles } from './world-canvas-roles'
import { drawWorldCanvas, type WorldLabelHit } from './world-canvas-renderer'
import { readWorldCanvasTheme, type WorldCanvasTheme } from './world-canvas-theme'
import {
  computeEdgeCurveOffsets,
  fitCameraToNodes,
  measureWorldCard,
  type WorldCamera
} from './world-canvas-viewport'
import type { WorldSelection } from './world-explorer-state'

export function useWorldCanvasController(args: {
  containerRef: React.RefObject<HTMLDivElement | null>
  canvasRef: React.RefObject<HTMLCanvasElement | null>
  page: WorldPage
  mode: 'search' | 'neighborhood' | 'ppr' | 'paths' | 'compare'
  displayLabels: ReadonlyMap<string, string>
  selection: WorldSelection | null
  hovered: WorldSelection | null
  t: Translate
}) {
  const { containerRef, canvasRef, page, mode, displayLabels, selection, hovered, t } = args
  const layoutClientRef = useRef<WorldCanvasLayoutClient | null>(null)
  const labelHits = useRef<WorldLabelHit[]>([])
  const roles = useMemo(() => worldNodeRoles(page), [page])
  const rafRef = useRef<number | null>(null)

  const [viewport, setViewport] = useState({ width: 760, height: 480, dpr: 1 })
  const [theme, setTheme] = useState<WorldCanvasTheme | null>(null)
  const [cameraState, setCameraState] = useState<{ key: string; camera: WorldCamera } | null>(null)
  const [draggedState, setDraggedState] = useState<{
    key: string
    positions: WorldLayoutPositions
  } | null>(null)

  const nodeDegrees = useMemo(() => {
    const counts = new Map<string, number>()
    for (const edge of page.edges) {
      counts.set(edge.from, (counts.get(edge.from) ?? 0) + 1)
      counts.set(edge.to, (counts.get(edge.to) ?? 0) + 1)
    }
    return counts
  }, [page.edges])

  const cardSizes = useMemo(() => {
    const map = new Map<string, ReturnType<typeof measureWorldCard>>()
    for (const node of page.nodes) {
      map.set(node.id, measureWorldCard(node, undefined, nodeDegrees.get(node.id) ?? 0))
    }
    return map
  }, [nodeDegrees, page.nodes])

  const layoutInputs = useMemo(() => {
    const nodes = page.nodes.map((node) => {
      const size = cardSizes.get(node.id) ?? measureWorldCard(node)
      return {
        id: node.id,
        kind: node.kind,
        width: size.width,
        height: size.height,
        weight: node.evidenceCount + 1,
        communityId: node.communityId
      }
    })
    const edges = page.edges.map((edge) => ({
      id: edge.id,
      from: edge.from,
      to: edge.to,
      weight: edge.evidenceCount + 1
    }))
    const algorithm = chooseLayoutAlgorithm(mode, nodes, edges)
    const signature = layoutTopologySignature(algorithm, nodes, edges)
    return { algorithm, nodes, edges, signature }
  }, [cardSizes, mode, page.edges, page.nodes])

  const presetPositions = useMemo(
    () => computePresetLayout(layoutInputs.nodes, layoutInputs.edges, layoutInputs.algorithm),
    [layoutInputs]
  )
  const [resolvedLayout, setResolvedLayout] = useState<{
    signature: string
    positions: WorldLayoutPositions
  } | null>(null)

  const layoutPositions =
    resolvedLayout?.signature === layoutInputs.signature
      ? resolvedLayout.positions
      : presetPositions
  const positions = useMemo(
    () =>
      draggedState?.key === layoutInputs.signature
        ? { ...layoutPositions, ...draggedState.positions }
        : layoutPositions,
    [draggedState, layoutInputs.signature, layoutPositions]
  )
  const curveOffsets = useMemo(() => computeEdgeCurveOffsets(page.edges), [page.edges])
  const autoCamera = useMemo(
    () => fitCameraToNodes(page.nodes, layoutPositions, cardSizes, viewport.width, viewport.height),
    [cardSizes, layoutPositions, page.nodes, viewport.height, viewport.width]
  )
  const fitCamera = useMemo(
    () => fitCameraToNodes(page.nodes, positions, cardSizes, viewport.width, viewport.height),
    [cardSizes, page.nodes, positions, viewport.height, viewport.width]
  )
  const camera = cameraState?.key === layoutInputs.signature ? cameraState.camera : autoCamera

  useEffect(() => {
    const client = new WorldCanvasLayoutClient()
    layoutClientRef.current = client
    return () => {
      client.dispose()
      layoutClientRef.current = null
    }
  }, [])

  useEffect(() => {
    const client = layoutClientRef.current
    if (!client) {
      return
    }
    let active = true
    void client
      .compute(layoutInputs.algorithm, layoutInputs.nodes, layoutInputs.edges)
      .then((result) => {
        if (!active || result.status !== 'ready') {
          return
        }
        setResolvedLayout({ signature: layoutInputs.signature, positions: result.positions })
        setCameraState(null)
      })
    return () => {
      active = false
    }
  }, [layoutInputs])

  useEffect(() => {
    const container = containerRef.current
    if (!container) {
      return
    }
    const syncMetrics = () => {
      const width = Math.max(1, container.clientWidth)
      const height = Math.max(1, container.clientHeight)
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      setViewport({ width, height, dpr })
      setTheme(readWorldCanvasTheme(container))
    }
    syncMetrics()
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncMetrics) : null
    resizeObserver?.observe(container)
    const mutationObserver =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => setTheme(readWorldCanvasTheme(container)))
        : null
    mutationObserver?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-theme']
    })
    return () => {
      resizeObserver?.disconnect()
      mutationObserver?.disconnect()
    }
  }, [containerRef])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !theme) {
      return
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return
    }
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
    }
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null
      labelHits.current = drawWorldCanvas(ctx, {
        roles,
        width: viewport.width,
        height: viewport.height,
        dpr: viewport.dpr,
        camera,
        theme,
        nodes: page.nodes,
        edges: page.edges,
        displayLabels,
        positions,
        sizes: cardSizes,
        curveOffsets,
        selectedItem: selection,
        hoveredItem: hovered,
        t
      })
    })
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
    }
  }, [
    camera,
    canvasRef,
    cardSizes,
    curveOffsets,
    displayLabels,
    hovered,
    page.edges,
    page.nodes,
    positions,
    roles,
    selection,
    t,
    theme,
    viewport.dpr,
    viewport.height,
    viewport.width
  ])

  const applyCamera = useCallback(
    (next: WorldCamera) => {
      setCameraState({ key: layoutInputs.signature, camera: next })
    },
    [layoutInputs.signature]
  )

  const moveNode = useCallback(
    (nodeId: string, x: number, y: number) => {
      setDraggedState((prev) => ({
        key: layoutInputs.signature,
        positions: {
          ...(prev?.key === layoutInputs.signature ? prev.positions : {}),
          [nodeId]: { x, y }
        }
      }))
    },
    [layoutInputs.signature]
  )

  return {
    viewport,
    labelHits,
    roles,
    cardSizes,
    positions,
    curveOffsets,
    camera,
    fitCamera,
    applyCamera,
    moveNode
  }
}
