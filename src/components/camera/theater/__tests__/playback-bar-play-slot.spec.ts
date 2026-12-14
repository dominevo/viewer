/**
 * @vitest-environment jsdom
 *
 * planning#1216: the play button does not move as the state changes.
 *
 * jsdom has no layout, so "play's x" is asserted through what DETERMINES it:
 * the row play sits in, the equal-weight sides around its cluster, and the
 * widths of the four transport slots beside it. If every state draws the same
 * skeleton with the same held slots, the disc is the bar's centre in all of
 * them; if any one differs (a slot at 0 pt, a side shaped to its content, a
 * single row where the others have two), the disc moves.
 *
 * States: live edge, live capturing, recorded playing, recorded paused, an
 * armed export selection, an armed delete selection, a held clip.
 */
import { describe, it, expect, afterEach } from 'vitest'
import React from 'react'
import { render, cleanup } from '@testing-library/react'

import { recordBinding } from '../../../../testing/record-binding.js'
import { ThemeProvider } from '../../../../theme/theme-provider.js'
import '../../../../app/i18n.js'
import i18n from '../../../../app/i18n.js'
import { TimelineScaleProvider } from '../TimelineScaleProvider.js'
import { TimelinePlaybackBar, type TimelinePlaybackBarProps } from '../TimelinePlaybackBar.js'
import type { ToolbarDensity } from '../timeline-scale-tokens.js'

afterEach(cleanup)

const NOOP = (): void => undefined

const BASE: TimelinePlaybackBarProps = {
  mode: 'playback',
  rate: 1,
  paused: false,
  loading: false,
  onTogglePause: NOOP,
  onJogBack: NOOP,
  onJogForward: NOOP,
  onStepFrame: NOOP,
  onSelectRate: NOOP,
  onGoLive: NOOP,
  onToggleLiveLock: NOOP,
  canWrap: true,
  record: recordBinding({ menu: ['selectExport', 'snapshot', 'deleteRecording'] }),
}

const STATES: Readonly<Record<string, Partial<TimelinePlaybackBarProps>>> = {
  'live edge': { mode: 'live', record: recordBinding({ kind: 'capture', menu: ['snapshot', 'recordLive'] }) },
  'live capturing': {
    mode: 'live',
    record: recordBinding({ kind: 'capture', menu: ['snapshot', 'recordLive'], active: true, canAccept: true }),
  },
  'recorded playing': {},
  'recorded paused': { paused: true },
  'export armed': { record: recordBinding({ active: true, canAccept: true, spanLabel: '1m20s' }) },
  'delete armed': { record: recordBinding({ kind: 'delete', active: true, canAccept: true, spanLabel: '1m20s' }) },
  'held clip': { clipHeld: true, record: undefined },
}

/** What fixes the disc's x: its row, the shape of that row, the slots beside it. */
function skeleton(width: number, density: ToolbarDensity, over: Partial<TimelinePlaybackBarProps>): string {
  const { container } = render(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(TimelineScaleProvider, {
        availableWidth: width,
        density,
        children: React.createElement(TimelinePlaybackBar, { ...BASE, ...over }),
      }),
    ),
  )
  const labels = [i18n.t('v2.streamBar.play'), i18n.t('v2.streamBar.pause')]
  const play = labels
    .map((l) => container.querySelector(`[aria-label="${l}"]`))
    .find((el): el is Element => el !== null)
  if (play === undefined) throw new Error('no play button')
  const anchor = play.parentElement as HTMLElement
  const centre = anchor.parentElement as HTMLElement
  const row = centre.parentElement as HTMLElement
  const toolbar = container.querySelector('[role="toolbar"]') as HTMLElement
  const px = (el: Element): string => (el as HTMLElement).style.width
  const grow = (el: Element | undefined): string => (el === undefined ? '-' : (el as HTMLElement).style.flexGrow)
  const kids = Array.from(row.children)
  const rowOfCentre = kids.length === 1
  return JSON.stringify({
    rowIndex: Array.from(toolbar.children).indexOf(row),
    rowKids: kids.length,
    // Equal-weight sides around the cluster, or the cluster alone and centred.
    sides: rowOfCentre ? 'alone' : [grow(kids[0]), grow(kids[kids.length - 1])],
    slots: Array.from(centre.children).map(px),
  })
}

describe('the play slot is the same in every state', () => {
  for (const width of [390, 1440]) {
    for (const density of ['small', 'medium'] as const) {
      it(`${width}pt, ${density}: one skeleton for all ${Object.keys(STATES).length} states`, () => {
        const seen = new Map<string, string>()
        for (const [name, over] of Object.entries(STATES)) {
          seen.set(name, skeleton(width, density, over))
          cleanup()
        }
        const first = seen.get('live edge')
        for (const [name, sig] of seen) expect(sig, name).toBe(first)
      })
    }
  }
})
