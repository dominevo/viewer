/**
 * @vitest-environment jsdom
 *
 * ProgressStrip, MOUNTED: an unknown progress sweeps, and under Reduce Motion the segment is there but does not move.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { withRepeat } from 'react-native-reanimated'
import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'

import { ProgressStrip, PROGRESS_STRIP_FILL_TEST_ID, PROGRESS_STRIP_SWEEP_TEST_ID } from '../ProgressStrip.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
const motion = vi.hoisted(() => ({ reduced: false }))
vi.mock('../../../theme/motion.js', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../theme/motion.js')>()), useReducedMotion: () => motion.reduced }))
vi.mock('react-native-reanimated', async (importOriginal) => ({ ...(await importOriginal<typeof import('react-native-reanimated')>()), withRepeat: vi.fn((to: unknown) => to) }))

afterEach(() => {
  cleanup()
  motion.reduced = false
  vi.mocked(withRepeat).mockClear()
})

function mountUnknown(): void {
  render(React.createElement(ProgressStrip, { progress: { kind: 'unknown' }, width: 100, height: 4, color: 'c', trackColor: 't' }))
}

describe('ProgressStrip, unknown', () => {
  it('sweeps', () => {
    mountUnknown()
    expect(withRepeat).toHaveBeenCalledTimes(1)
  })

  it('under Reduce Motion the segment is static, and still not a filled bar', () => {
    motion.reduced = true
    mountUnknown()
    expect(withRepeat).not.toHaveBeenCalled()
    expect(screen.getByTestId(PROGRESS_STRIP_SWEEP_TEST_ID)).toBeTruthy()
    expect(screen.queryByTestId(PROGRESS_STRIP_FILL_TEST_ID)).toBeNull()
  })
})
