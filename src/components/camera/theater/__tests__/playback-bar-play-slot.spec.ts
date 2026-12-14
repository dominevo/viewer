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
import { render, cleanup, fireEvent } from '@testing-library/react'

import { recordBinding } from '../../../../testing/record-binding.js'
import { ThemeProvider } from '../../../../theme/theme-provider.js'
import '../../../../app/i18n.js'
import i18n from '../../../../app/i18n.js'
import { TimelineScaleProvider } from '../TimelineScaleProvider.js'
import { TimelinePlaybackBar, type TimelinePlaybackBarProps, type TrainingCollectView } from '../TimelinePlaybackBar.js'
import type { ToolbarDensity } from '../timeline-scale-tokens.js'

afterEach(cleanup)

const NOOP = (): void => undefined

/** The host's training control, as the bar hands it a view: a segment, or nothing (the menu row opens it). */
const TRAINING_ID = 'stand-in-training'
const TRAINING: TimelinePlaybackBarProps['trainingCollect'] = {
  enabled: true,
  render: (view) => React.createElement(TrainingStandIn, { view }),
}
function TrainingStandIn({ view }: { readonly view: TrainingCollectView }): React.JSX.Element | null {
  const { onAvailable, openRef } = view
  React.useEffect(() => {
    onAvailable(true)
    openRef.current = NOOP
    return () => onAvailable(false)
  }, [onAvailable, openRef])
  return view.appearance === 'hidden'
    ? null
    : React.createElement('button', { 'data-testid': TRAINING_ID, 'aria-label': 'Add frame to collection' })
}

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
  trainingCollect: TRAINING,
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
  'held clip': { clipHeld: true, paused: true, record: undefined, clipLoop: { enabled: false, onToggle: NOOP } },
  'no record binding': { paused: true, record: undefined },
}

function symmetric(slots: readonly string[]): string {
  const n = slots.length
  const mirrored = slots.every((w, i) => w === slots[n - 1 - i])
  return mirrored ? 'symmetric' : `lopsided ${slots.join(',')}`
}

/** What fixes the disc's x: its row, the shape of that row, the slots beside it. */
function skeleton(
  width: number,
  density: ToolbarDensity,
  over: Partial<TimelinePlaybackBarProps>,
  held = true,
): string {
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
    // The narrow rungs shed the held slots, so the widths differ by mode there;
    // what keeps the disc centred is that they are SYMMETRIC around it.
    slots: held ? Array.from(centre.children).map(px) : symmetric(Array.from(centre.children).map(px)),
  })
}

describe('the play slot is the same in every state', () => {
  for (const width of [320, 390, 1440]) {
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

  // The narrow rungs draw ONE capture button instead of the block: the skeleton
  // is still the same in every state.
  for (const width of [250, 320]) {
    it(`${width}pt on a host that cannot wrap (the one-capture-button rungs): one skeleton for every state`, () => {
      const seen = new Map<string, string>()
      for (const [name, over] of Object.entries(STATES)) {
        seen.set(name, skeleton(width, 'small', { ...over, canWrap: false }, false))
        cleanup()
      }
      const first = seen.get('live edge')
      expect(first).toContain('symmetric')
      for (const [name, sig] of seen) expect(sig, name).toBe(first)
    })
  }
})

function mount(width: number, over: Partial<TimelinePlaybackBarProps>): HTMLElement {
  return render(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(TimelineScaleProvider, {
        availableWidth: width,
        density: 'small',
        children: React.createElement(TimelinePlaybackBar, { ...BASE, ...over }),
      }),
    ),
  ).container
}

describe('send-frame-to-training stays reachable where the block cannot hold it', () => {
  const NO_BLOCK = {
    'a held clip': STATES['held clip'],
    'a recorded surface with no record binding (an empty menu)': STATES['no record binding'],
  }
  for (const [name, over] of Object.entries(NO_BLOCK)) {
    it(`${name}: the training segment stands alone, at 390 and 1440`, () => {
      for (const width of [390, 1440]) {
        const root = mount(width, over)
        expect(root.querySelector(`[data-testid="${TRAINING_ID}"]`), String(width)).not.toBeNull()
        cleanup()
      }
    })
  }

  it('the block states carry it as the third segment; a narrow host opens it from the capture menu', () => {
    expect(mount(390, STATES['recorded paused']).querySelector(`[data-testid="${TRAINING_ID}"]`)).not.toBeNull()
    cleanup()
    const root = mount(250, { ...STATES['recorded paused'], canWrap: false })
    fireEvent.click(root.querySelector('[data-testid="playback-bar-record"]')!)
    expect(document.body.querySelector('[data-testid="theater-send-frame-to-training-row"]')).not.toBeNull()
  })
})
