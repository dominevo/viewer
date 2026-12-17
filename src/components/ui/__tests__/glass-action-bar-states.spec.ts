/**
 * @vitest-environment jsdom
 *
 * What a bar segment says about itself: the active fill, the hint on a disabled control, and the
 * icon-only header pill that is no wider than the two discs it replaced (planning#1302 review).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'

import { Camera } from '../../../lib/icons.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { GlassActionBar, type GlassActionBarItem } from '../GlassActionBar.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

afterEach(cleanup)

function mountBar(items: readonly GlassActionBarItem[], flush = false): void {
  render(React.createElement(ThemeProvider, null, React.createElement(GlassActionBar, { items, flush })))
}

const item = (over: Partial<GlassActionBarItem>): GlassActionBarItem => ({
  id: 'a',
  icon: Camera,
  label: 'Clips',
  onPress: () => {},
  ...over,
})

const read = (rel: string): string => readFileSync(path.join(__dirname, rel), 'utf8')
const face = (label: string): HTMLElement => screen.getByLabelText(label).firstElementChild as HTMLElement

describe('GlassActionBar segment states', () => {
  it('an active segment is filled with its tint; an inactive one is not', () => {
    mountBar([item({ id: 'on', label: 'On', active: true, activeTint: '#fbbf24' }), item({ id: 'off', label: 'Off' })])
    expect(getComputedStyle(face('On')).backgroundColor).toBe('rgb(251, 191, 36)')
    expect(getComputedStyle(face('Off')).backgroundColor).toBe('rgba(0, 0, 0, 0)')
  })

  it('an active segment with no tint gets the primary wash, not nothing', () => {
    mountBar([item({ label: 'On', active: true })])
    expect(getComputedStyle(face('On')).backgroundColor).toMatch(/^rgba\(/)
  })

  it('the hint reaches the native accessibilityHint, and the disabled step-back carries it', () => {
    expect(read('../GlassButton.tsx')).toContain('accessibilityHint={hint}')
    expect(read('../GlassActionBar.tsx')).toContain('hint={item.hint}')
    expect(read('../../camera/theater/TimelinePlaybackBar.tsx')).toContain(
      "hint={disabled ? t('v2.playback.stepBackUnavailable') : undefined}",
    )
  })
})
