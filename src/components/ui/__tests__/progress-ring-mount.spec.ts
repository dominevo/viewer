/**
 * @vitest-environment jsdom
 *
 * ProgressRing, MOUNTED: an unknown value is a turning arc with no number (never drawn as 0), 0 is a known empty
 * ring that says 0, 1 says 100, and a centre child is drawn inside.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cancelAnimation, withRepeat } from 'react-native-reanimated'
import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { Text } from 'react-native'

import '../../../app/i18n.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { ProgressRing, PROGRESS_RING_ARC_TEST_ID, PROGRESS_RING_SWEEP_TEST_ID } from '../ProgressRing.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
const motion = vi.hoisted(() => ({ reduced: false }))
vi.mock('../../../theme/motion.js', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../theme/motion.js')>()), useReducedMotion: () => motion.reduced }))
vi.mock('react-native-reanimated', async (importOriginal) => ({ ...(await importOriginal<typeof import('react-native-reanimated')>()), withRepeat: vi.fn((to: unknown) => to), cancelAnimation: vi.fn() }))

afterEach(() => {
  cleanup()
  motion.reduced = false
  vi.mocked(withRepeat).mockClear()
  vi.mocked(cancelAnimation).mockClear()
})

function mount(el: React.ReactElement) {
  return render(React.createElement(ThemeProvider, null, el))
}

describe('ProgressRing', () => {
  it('null is unknown: a sweep, no arc, and no value announced', () => {
    mount(React.createElement(ProgressRing, { value: null, label: 'Download' }))
    const ring = screen.getByRole('progressbar')
    expect(ring.getAttribute('aria-label')).toBe('Download')
    expect(ring.getAttribute('aria-valuenow')).toBeNull()
    expect(screen.queryByTestId(PROGRESS_RING_ARC_TEST_ID)).toBeNull()
    expect(screen.getByTestId(PROGRESS_RING_SWEEP_TEST_ID)).toBeTruthy()
  })

  it('0 is a known empty ring that announces 0, not a sweep', () => {
    mount(React.createElement(ProgressRing, { value: 0 }))
    const ring = screen.getByRole('progressbar')
    expect(ring.getAttribute('aria-valuenow')).toBe('0')
    expect(screen.getByTestId(PROGRESS_RING_ARC_TEST_ID)).toBeTruthy()
    expect(screen.queryByTestId(PROGRESS_RING_SWEEP_TEST_ID)).toBeNull()
  })

  it('1 announces 100', () => {
    mount(React.createElement(ProgressRing, { value: 1 }))
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('100')
  })

  it('draws the centre content inside the ring', () => {
    mount(React.createElement(ProgressRing, { value: 0.4 }, React.createElement(Text, null, '40%')))
    expect(screen.getByText('40%')).toBeTruthy()
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('40')
  })

  it('unknown turns (a repeat starts) and unmount cancels it', () => {
    const view = mount(React.createElement(ProgressRing, { value: null }))
    expect(withRepeat).toHaveBeenCalledTimes(1)
    view.unmount()
    expect(cancelAnimation).toHaveBeenCalled()
  })

  it('under Reduce Motion unknown is a static arc: no repeat, still no number', () => {
    motion.reduced = true
    mount(React.createElement(ProgressRing, { value: null }))
    expect(withRepeat).not.toHaveBeenCalled()
    expect(screen.getByTestId(PROGRESS_RING_SWEEP_TEST_ID)).toBeTruthy()
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBeNull()
  })
})
