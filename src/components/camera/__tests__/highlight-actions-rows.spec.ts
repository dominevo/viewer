/**
 * @vitest-environment jsdom
 *
 * planning#861 — each trigger's "React with" chips: Border / Vibration / Sound.
 * The last chip cannot be unticked, and the chips live only behind the switch.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'
import React from 'react'

import '../../../app/i18n.js'
import { mountScreen } from '../../../testing/mount.js'
import { HighlightTriggerRows } from '../HighlightTriggerRows.js'
import { GRID_HIGHLIGHT_DEFAULTS, type GridHighlightSettings } from '../../../store/grid-store.js'
import { coerceGridHostMessage } from '../../../grid-embed/embed-messages.js'

afterEach(cleanup)

function mount(highlight: GridHighlightSettings) {
  const patches: Partial<GridHighlightSettings>[] = []
  const { container } = mountScreen(
    React.createElement(HighlightTriggerRows, {
      highlight,
      onSetHighlight: (p: Partial<GridHighlightSettings>) => patches.push(p),
    }),
  )
  return { root: container, patches }
}

const chip = (root: HTMLElement, label: string): HTMLElement | null =>
  [...root.querySelectorAll<HTMLElement>('[role="button"]')].find((el) => el.textContent === label) ?? null

describe('the React-with chips of a trigger', () => {
  it('appear only while the trigger is on', () => {
    const off = mount({ ...GRID_HIGHLIGHT_DEFAULTS, motion: false })
    expect(chip(off.root, 'Border')).toBeNull()
    cleanup()
    const on = mount({ ...GRID_HIGHLIGHT_DEFAULTS, motion: true })
    expect(chip(on.root, 'Border')).not.toBeNull()
    expect(on.root.textContent).toContain('React with')
  })

  it('the only action cannot be unticked: the patch carries the same list', () => {
    const { root, patches } = mount({ ...GRID_HIGHLIGHT_DEFAULTS, motion: true })
    fireEvent.click(chip(root, 'Border')!)
    expect(patches).toEqual([{ motionActions: ['border'] }])
  })

  it('ticking Sound adds it beside the border, on that trigger only', () => {
    const { root, patches } = mount({ ...GRID_HIGHLIGHT_DEFAULTS, motion: true })
    fireEvent.click(chip(root, 'Sound')!)
    expect(patches).toEqual([{ motionActions: ['border', 'sound'] }])
  })

  it('offers the shared "Vibration and sound" row', () => {
    const { root } = mount({ ...GRID_HIGHLIGHT_DEFAULTS })
    expect(root.textContent).toContain('Vibration and sound')
  })
})

describe('the vibration message from the page', () => {
  it('is accepted with a known intensity, rejected otherwise', () => {
    expect(coerceGridHostMessage({ type: 'highlightVibrate', deviceId: 4, intensity: 'heavy' })).toEqual({
      type: 'highlightVibrate',
      deviceId: 4,
      intensity: 'heavy',
    })
    expect(coerceGridHostMessage({ type: 'highlightVibrate', deviceId: 4, intensity: 'max' })).toBeNull()
  })
})
