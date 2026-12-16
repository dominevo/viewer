/**
 * @vitest-environment jsdom
 *
 * The served quality, spoken by the speed / quality chip (#568, planning#1296).
 *
 * While a clip or recording plays, the bar reports the tier the hub actually
 * served. It used to be a letter pinned to the corner of the play disc, which
 * needed its own opaque surface to be readable over the accent disc and the
 * picture. It is the lower line of the chip in the left glass group now, and
 * the chip's accessible name carries the sentence: a matching tier reads in
 * the muted tone, a degraded one in the warning tone.
 */
import { describe, it, expect, afterEach } from 'vitest'
import React from 'react'
import { render, cleanup } from '@testing-library/react'

import { ThemeProvider } from '../../../../theme/theme-provider.js'
import '../../../../app/i18n.js'
import { CHIP_TEST_ID, TimelinePlaybackBar } from '../TimelinePlaybackBar.js'
import type { ServedProfileReport } from '../../../../recording/recording-messages.js'

afterEach(cleanup)

const NOOP = (): void => undefined

function chipFor(servedTier: ServedProfileReport): HTMLElement {
  const { container } = render(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(TimelinePlaybackBar, {
        mode: 'playback',
        rate: 1,
        paused: false,
        loading: false,
        onTogglePause: NOOP,
        onJogBack: NOOP,
        onJogForward: NOOP,
        onSelectRate: NOOP,
        onGoLive: NOOP,
        clipHeld: true,
        servedTier,
      }),
    ),
  )
  const chip = container.querySelector<HTMLElement>(`[data-testid="${CHIP_TEST_ID}"]`)
  if (chip === null) throw new Error('no speed / quality chip drawn')
  return chip
}

/** The chip's lower line: the served tier's word. */
function servedLine(chip: HTMLElement): HTMLElement {
  const line = [...chip.querySelectorAll<HTMLElement>('div')].find((node) => node.textContent === 'Low')
  if (line === undefined) throw new Error('the chip names no served tier')
  return line
}

describe('the chip speaks the served tier', () => {
  it('a matching tier is named under the speed, and the label says it is being played', () => {
    const chip = chipFor({ profile: 'low', requested: 'low' })
    expect(chip.getAttribute('aria-label')).toContain('Playing')
    expect(servedLine(chip).textContent).toBe('Low')
  })

  it('a degraded tier names what was served and what was asked, in a different tone', () => {
    const matching = getComputedStyle(servedLine(chipFor({ profile: 'low', requested: 'low' }))).color
    cleanup()
    const chip = chipFor({ profile: 'low', requested: 'high' })
    expect(chip.getAttribute('aria-label')).toMatch(/High/)
    expect(getComputedStyle(servedLine(chip)).color).not.toBe(matching)
  })
})
