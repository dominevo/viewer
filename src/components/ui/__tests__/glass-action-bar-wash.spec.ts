/**
 * @vitest-environment jsdom
 *
 * The active wash fills the capsule. The bar pads its row by `GLASS_BAR.padX`, and the wash was the segment's 44 pt box:
 * a lit `⋯` read as a disc inside a wider capsule, with a dark crescent at each side (operator, 2026-12-25).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { View } from 'react-native'

import { Camera } from '../../../lib/icons.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { GLASS_BAR } from '../../../theme/tokens.js'
import { GlassActionBar, type GlassActionBarEntry, type GlassActionBarProps } from '../GlassActionBar.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

afterEach(cleanup)

const PAD = -GLASS_BAR.padX

function mountBar(ids: readonly string[], lit: string, props: Partial<GlassActionBarProps> = {}): void {
  const items: readonly GlassActionBarEntry[] = ids.map((id) =>
    id === '|' ? { id, divider: true } : { id, icon: Camera, label: id, onPress: () => {}, active: id === lit },
  )
  render(React.createElement(ThemeProvider, null, React.createElement(GlassActionBar, { items, testID: 'bar', ...props })))
}

/** How far the wash of `id` reaches past its own segment, `[left, right]`. */
function reach(id: string): readonly [number, number] {
  const style = getComputedStyle(screen.getByTestId(`segment-wash-${id}`))
  return [Number.parseFloat(style.left), Number.parseFloat(style.right)]
}

describe('the active wash of a glass bar', () => {
  it('fills the capsule when the bar has one segment, whatever the segment size', () => {
    for (const segment of ['default', 'dense', 'compact'] as const) {
      mountBar(['only'], 'only', { segment })
      expect(reach('only')).toEqual([PAD, PAD])
      cleanup()
    }
  })

  it('reaches the end of the capsule from an end segment, and only that end', () => {
    mountBar(['a', 'b', 'c'], 'a')
    expect(reach('a')).toEqual([PAD, 0])
    cleanup()
    mountBar(['a', 'b', 'c'], 'c')
    expect(reach('c')).toEqual([0, PAD])
  })

  it('a middle segment keeps its own box', () => {
    mountBar(['a', 'b', 'c'], 'b')
    expect(reach('b')).toEqual([0, 0])
  })

  it('stops at leading / trailing content, at a divider, and has nothing to fill in a flush bar', () => {
    const extra = React.createElement(View)
    mountBar(['only'], 'only', { leading: extra })
    expect(reach('only')).toEqual([0, PAD])
    cleanup()
    mountBar(['only'], 'only', { trailing: extra })
    expect(reach('only')).toEqual([PAD, 0])
    cleanup()
    mountBar(['|', 'only', '|'], 'only')
    expect(reach('only')).toEqual([0, 0])
    cleanup()
    mountBar(['only'], 'only', { flush: true })
    expect(reach('only')).toEqual([0, 0])
  })

  it('takes no press and leaves the 44 pt hit and the bar height alone', () => {
    mountBar(['only'], 'only')
    expect(getComputedStyle(screen.getByTestId('segment-wash-only')).pointerEvents).toBe('none')
    expect(getComputedStyle(screen.getByLabelText('only').firstElementChild as HTMLElement).width).toBe(`${String(GLASS_BAR.segment)}px`)
    expect(getComputedStyle(screen.getByTestId('bar')).height).toBe(`${String(GLASS_BAR.height)}px`)
  })

  it('an unlit segment draws no wash', () => {
    mountBar(['a'], 'none')
    expect(screen.queryByTestId('segment-wash-a')).toBeNull()
  })
})
