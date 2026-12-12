import { describe, expect, it } from 'vitest'
import { shouldShowMobileButton } from './SidebarNav'

describe('sidebar Mobile item visibility', () => {
  it('stays hidden before settings load and when no choice is saved', () => {
    expect(shouldShowMobileButton(null)).toBe(false)
    expect(shouldShowMobileButton(undefined)).toBe(false)
    expect(shouldShowMobileButton({})).toBe(false)
  })

  it('stays hidden even when a legacy preference enabled the companion', () => {
    expect(shouldShowMobileButton({ showMobileButton: true })).toBe(false)
    expect(shouldShowMobileButton({ showMobileButton: false })).toBe(false)
  })
})
