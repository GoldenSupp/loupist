import { describe, expect, it } from 'vitest'
import {
  normalizeWorkspaceTreeHeight,
  WORKSPACE_TREE_MAX_STORED_HEIGHT,
  WORKSPACE_TREE_MIN_HEIGHT
} from './investment-view-prefs'
import { computeWorkspaceTreeMaxHeight } from './WorkspaceObjectTreeResizeHandle'

describe('workspace tree height resize', () => {
  it('normalizes and clamps persisted heights', () => {
    expect(normalizeWorkspaceTreeHeight(null)).toBeNull()
    expect(normalizeWorkspaceTreeHeight(undefined)).toBeNull()
    expect(normalizeWorkspaceTreeHeight(0)).toBeNull()
    expect(normalizeWorkspaceTreeHeight(-20)).toBeNull()
    expect(normalizeWorkspaceTreeHeight(Number.NaN)).toBeNull()
    expect(normalizeWorkspaceTreeHeight('240')).toBeNull()
    expect(normalizeWorkspaceTreeHeight(40)).toBe(WORKSPACE_TREE_MIN_HEIGHT)
    expect(normalizeWorkspaceTreeHeight(9999)).toBe(WORKSPACE_TREE_MAX_STORED_HEIGHT)
    expect(normalizeWorkspaceTreeHeight(243.6)).toBe(244)
  })

  it('preserves minimum space for the worktree list above when computing max height', () => {
    expect(computeWorkspaceTreeMaxHeight(200, 340)).toBe(400)
    expect(computeWorkspaceTreeMaxHeight(220, 100)).toBe(220)
    expect(computeWorkspaceTreeMaxHeight(200, Number.POSITIVE_INFINITY)).toBe(
      WORKSPACE_TREE_MAX_STORED_HEIGHT
    )
  })
})
