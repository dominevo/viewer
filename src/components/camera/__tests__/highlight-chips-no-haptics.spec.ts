/**
 * @vitest-environment jsdom
 *
 * planning#936 — a device without a haptic engine (an iPad) shows the
 * Vibration chip disabled with a note, like the web build.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import React from 'react'

const available = vi.fn(() => true)
vi.mock('../../../lib/haptics-support.js', () => ({ hapticsAvailable: () => available() }))

import '../../../app/i18n.js'
import { mountScreen } from '../../../testing/mount.js'
import { HighlightActionChips } from '../HighlightActionChips.js'

afterEach(cleanup)

const mount = () =>
  mountScreen(React.createElement(HighlightActionChips, { actions: ['border'], onChange: () => {} })).container

describe('Vibration chip on a device without haptics', () => {
  it('shows a note and disables the chip', () => {
    available.mockReturnValue(false)
    const root = mount()
    expect(root.textContent).toContain('This device has no vibration')
    const chip = [...root.querySelectorAll<HTMLElement>('[role="button"]')].find((e) => e.textContent === 'Vibration')
    expect(chip?.getAttribute('aria-disabled')).toBe('true')
  })
  it('shows no note where haptics exist', () => {
    available.mockReturnValue(true)
    expect(mount().textContent).not.toContain('no vibration')
  })
})
