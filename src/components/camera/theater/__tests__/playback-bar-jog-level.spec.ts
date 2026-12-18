/**
 * @vitest-environment jsdom
 *
 * The jog level on the playback bar (planning#1295): the ↺ / ↻ icons wear the
 * current level as a number, the speed / quality chip's menu is where it is
 * picked, and a clip holding the frame (prev / next clip) shows no number.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import React from 'react'
import { render, cleanup, fireEvent } from '@testing-library/react'

import { ThemeProvider } from '../../../../theme/theme-provider.js'
import '../../../../app/i18n.js'
import {
  JOG_BADGE_TEST_ID,
  JOG_LEVEL_OPTION_TEST_ID,
  TimelinePlaybackBar,
  type TimelinePlaybackBarProps,
} from '../TimelinePlaybackBar.js'
import { useJogLevelStore } from '../../../../store/jog-level-store.js'
import { DEFAULT_JOG_LEVEL_MS, JOG_LEVELS_MS } from '../../../../recording/jog-level.js'

const NOOP = (): void => undefined

beforeEach(() => {
  useJogLevelStore.setState({ levelMs: DEFAULT_JOG_LEVEL_MS, hydrated: true })
})
afterEach(cleanup)

function mountBar(over: Partial<TimelinePlaybackBarProps> = {}): HTMLElement {
  const props: TimelinePlaybackBarProps = {
    mode: 'playback',
    rate: 1,
    paused: true,
    loading: false,
    onTogglePause: NOOP,
    onJogBack: NOOP,
    onJogForward: NOOP,
    onStepFrame: NOOP,
    onSelectRate: NOOP,
    onGoLive: NOOP,
    ...over,
  }
  return render(React.createElement(ThemeProvider, null, React.createElement(TimelinePlaybackBar, props))).container
}

const badges = (root: HTMLElement): readonly string[] =>
  [...root.querySelectorAll(`[data-testid="${JOG_BADGE_TEST_ID}"]`)].map((n) => n.textContent ?? '')

describe('the number on the jog icons', () => {
  it('is 10 by default, on both buttons', () => {
    expect(badges(mountBar())).toEqual(['10', '10'])
  })

  it.each([
    [1000, '1', 'Back 1 second'],
    [5000, '5', 'Back 5 seconds'],
    [30000, '30', 'Back 30 seconds'],
    [60000, '1m', 'Back 1 minute'],
  ] as const)('shows %i ms as "%s" and names it in the label', (levelMs, badge, label) => {
    useJogLevelStore.setState({ levelMs })
    const root = mountBar()
    expect(badges(root)).toEqual([badge, badge])
    expect(root.querySelector(`[aria-label="${label}"]`)).not.toBeNull()
  })

  it('is absent while a clip holds the frame: the pair is prev / next clip', () => {
    const root = mountBar({ clipHeld: true, onClipPrev: NOOP, onClipNext: NOOP })
    expect(badges(root)).toEqual([])
    expect(root.querySelector('[aria-label="Previous clip"]')).not.toBeNull()
  })
})

describe('the level is a third choice in the chip menu', () => {
  const openMenu = (root: HTMLElement): void => {
    fireEvent.click(root.querySelector('[data-testid="playback-bar-chip"]') as Element)
  }
  const option = (ms: number): HTMLElement | null =>
    document.body.querySelector(`[data-testid="${JOG_LEVEL_OPTION_TEST_ID}-${ms}"]`)

  it('lists every level next to the speed rows, and picking one stores it', () => {
    const onSelectRate = vi.fn()
    const root = mountBar({ onSelectRate })
    openMenu(root)
    for (const level of JOG_LEVELS_MS) expect(option(level), String(level)).not.toBeNull()
    fireEvent.click(option(30000) as Element)
    expect(useJogLevelStore.getState().levelMs).toBe(30000)
    expect(onSelectRate).not.toHaveBeenCalled()
    expect(badges(root)).toEqual(['30', '30'])
  })

  it('is not offered while a clip holds the frame', () => {
    const root = mountBar({ clipHeld: true, onClipPrev: NOOP, onClipNext: NOOP })
    openMenu(root)
    expect(option(30000)).toBeNull()
  })
})
