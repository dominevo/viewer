/**
 * @vitest-environment jsdom
 *
 * The bar lays itself out by the room it has (`playback-bar-fit.ts`), mounted
 * on the real component inside a real `TimelineScaleProvider`:
 *
 *  - where one row fits, nothing changes;
 *  - where it does not and the host can grow, it WRAPS — every control kept;
 *  - where the host cannot grow, record + speed move behind ONE overflow
 *    button, and the menu carries both.
 *
 * jsdom has no layout, so what is asserted is which controls are drawn and
 * where they live; that the chosen tier FITS is `playback-bar-fit.spec.ts`,
 * and the overlap itself was measured in a browser (2026-10-06).
 */
import { recordBinding } from '../../../../testing/record-binding.js'
import type { RecordControlBinding } from '../../../../recording/record-control.js'
import { describe, it, expect, afterEach, vi } from 'vitest'
import React from 'react'
import { render, cleanup, fireEvent } from '@testing-library/react'

import { ThemeProvider } from '../../../../theme/theme-provider.js'
import '../../../../app/i18n.js'
import { TimelineScaleProvider } from '../TimelineScaleProvider.js'
import {
  TimelinePlaybackBar,
  OVERFLOW_TEST_ID,
  RECORD_TEST_ID,
  type TimelinePlaybackBarProps,
} from '../TimelinePlaybackBar.js'
import type { ToolbarDensity } from '../timeline-scale-tokens.js'

afterEach(cleanup)

const NOOP = (): void => undefined

function mountBar(
  width: number,
  density: ToolbarDensity,
  canWrap: boolean,
  onMenuAction: RecordControlBinding['onMenuAction'] = NOOP,
  mode: TimelinePlaybackBarProps['mode'] = 'playback',
): HTMLElement {
  const props: TimelinePlaybackBarProps = {
    mode,
    rate: 1,
    paused: true,
    loading: false,
    onTogglePause: NOOP,
    onJogBack: NOOP,
    onJogForward: NOOP,
    onStepFrame: NOOP,
    onSelectRate: NOOP,
    onGoLive: NOOP,
    record: recordBinding({ onMenuAction }),
    canWrap,
  }
  const { container } = render(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(TimelineScaleProvider, {
        availableWidth: width,
        density,
        children: React.createElement(TimelinePlaybackBar, props),
      }),
    ),
  )
  return container
}

const byLabel = (root: HTMLElement, label: string): HTMLElement | null =>
  root.querySelector(`[aria-label="${label}"]`)

const byId = (root: HTMLElement, id: string): HTMLElement | null =>
  root.querySelector(`[data-testid="${id}"]`)

/** The bar's rows: direct children of the toolbar (the clip track is absent here). */
function rows(root: HTMLElement): number {
  return root.querySelector('[role="toolbar"]')?.children.length ?? 0
}

describe('the operator’s rail — 380pt, medium density', () => {
  it('wraps onto two rows and keeps every control in the row', () => {
    const root = mountBar(380, 'medium', true)
    expect(rows(root)).toBe(2)
    for (const label of ['−10s', 'Previous frame', 'Play', 'Next frame', '+10s', 'Playback speed']) {
      expect(byLabel(root, label), label).not.toBeNull()
    }
    // Collapsed dot or the actions drawn out: the record control is on the row either way.
    expect(byId(root, RECORD_TEST_ID) ?? byId(root, `${RECORD_TEST_ID}-snapshot`)).not.toBeNull()
    expect(byId(root, OVERFLOW_TEST_ID)).toBeNull()
  })

  it('at small density it wraps too — the 44pt transport no longer fits one row', () => {
    const root = mountBar(380, 'small', true)
    expect(rows(root)).toBe(2)
    expect(byLabel(root, 'Playback speed')).not.toBeNull()
    expect(byId(root, OVERFLOW_TEST_ID)).toBeNull()
  })
})

describe('the operator’s wide rail — 420pt, medium density (2026-10-07)', () => {
  it('is TWO rows with every control while the transport is shown', () => {
    const root = mountBar(420, 'medium', true)
    expect(rows(root)).toBe(2)
    for (const label of ['−10s', 'Previous frame', 'Play', 'Next frame', '+10s', 'Playback speed']) {
      expect(byLabel(root, label), label).not.toBeNull()
    }
    // Collapsed dot or the actions drawn out: the record control is on the row either way.
    expect(byId(root, RECORD_TEST_ID) ?? byId(root, `${RECORD_TEST_ID}-snapshot`)).not.toBeNull()
    expect(byId(root, OVERFLOW_TEST_ID)).toBeNull()
  })
})

describe('the live edge (planning#1216)', () => {
  // The rung is judged on the WORST case over every mode, so the live edge
  // draws the skeleton the recorded modes draw: the same rows, the transport's
  // slots held, so the play button does not move when the mode changes.
  it('is the same TWO rows as playback on the 420pt rail, the empty slots held', () => {
    const live = mountBar(420, 'medium', true, NOOP, 'live')
    expect(rows(live)).toBe(rows(mountBar(420, 'medium', true)))
    expect(rows(live)).toBe(2)
    expect(byLabel(live, '−10s')).toBeNull()
    expect(byId(live, OVERFLOW_TEST_ID)).toBeNull()
  })

  it('is the same rows as playback on a 390pt phone too', () => {
    expect(rows(mountBar(390, 'small', true, NOOP, 'live'))).toBe(rows(mountBar(390, 'small', true)))
  })
})

describe('a host that cannot grow a row', () => {
  it('folds the capture block into ONE capture button, speed behind ONE overflow, and keeps the ±10 s jog', () => {
    const root = mountBar(460, 'medium', false)
    expect(rows(root)).toBe(1)
    expect(byId(root, OVERFLOW_TEST_ID)).not.toBeNull()
    expect(byLabel(root, 'Playback speed')).toBeNull()
    // One capture button: no snapshot segment beside it.
    expect(byId(root, RECORD_TEST_ID)).not.toBeNull()
    expect(byId(root, `${RECORD_TEST_ID}-snapshot`)).toBeNull()
    expect(byLabel(root, '−10s')).not.toBeNull()
    expect(byLabel(root, '+10s')).not.toBeNull()
  })

  it('the overflow menu carries every rate; the capture menu carries the actions, which still act', () => {
    const onMenuAction = vi.fn()
    const root = mountBar(460, 'medium', false, onMenuAction)
    fireEvent.click(byId(root, OVERFLOW_TEST_ID)!)
    const rates = [...root.querySelectorAll('[role="menuitem"]')].map((el) => el.getAttribute('aria-label'))
    expect(rates).toContain('1×')
    fireEvent.click(byId(root, OVERFLOW_TEST_ID)!)

    fireEvent.click(byId(root, RECORD_TEST_ID)!)
    const items = [...root.querySelectorAll('[role="menuitem"]')].map((el) => el.getAttribute('aria-label'))
    expect(items).toContain('Export')
    expect(items).toContain('Snapshot')

    fireEvent.click(byId(root, `${RECORD_TEST_ID}-selectExport`)!)
    expect(onMenuAction).toHaveBeenCalledWith('selectExport')
    // Choosing closes the menu.
    expect(root.querySelector('[role="menuitem"]')).toBeNull()
  })
})
