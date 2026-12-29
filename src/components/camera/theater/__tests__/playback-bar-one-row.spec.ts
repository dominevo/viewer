/**
 * @vitest-environment jsdom
 *
 * The ONE-row playback bar (planning#1296) at the two widths of a phone.
 *
 * The row is fixed points spread by `space-between`, so what it holds at a
 * width is the exact sum `playback-bar-fit.ts` prices. The old wrap ladder
 * would have drawn a second row (or hidden verbs behind a "more" button) at
 * 375; here nothing wraps and nothing hides: at 375 paused the +-10 s drop and
 * the frame steps stay, at 390 all five transport buttons fit.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import React from 'react'
import { render, cleanup, fireEvent } from '@testing-library/react'

import { recordBinding } from '../../../../testing/record-binding.js'
import { ThemeProvider } from '../../../../theme/theme-provider.js'
import '../../../../app/i18n.js'
import { TimelineScaleProvider } from '../TimelineScaleProvider.js'
import { hitSlopFor } from '../../../../timeline/timeline-scale-tokens.js'
import {
  EXPORT_MORE_TEST_ID,
  RECORD_TEST_ID,
  SLOT_END_TEST_ID,
  SLOT_START_TEST_ID,
  TRAINING_ROW_TEST_ID,
  TimelinePlaybackBar,
  type TimelinePlaybackBarProps,
} from '../TimelinePlaybackBar.js'
import {
  CENTRE_GLYPH,
  centreButton,
  estimateRowWidth,
  leftGroupWidth,
  playbackBarCentreOffset,
  playbackBarFit,
  playbackBarIsCentred,
  playbackBarMetrics,
  playbackBarRoom,
  playbackBarSlotWidth,
  playbackBarSlotWidths,
  sideWidth,
  trailingWidth,
  transportWidth,
} from '../playback-bar-fit.js'

afterEach(cleanup)

const NOOP = (): void => undefined

function mountBar(width: number, over: Partial<TimelinePlaybackBarProps> = {}): HTMLElement {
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
    record: recordBinding({ menu: ['snapshot', 'selectExport'] }),
    quality: {
      value: 'auto',
      label: 'Auto',
      options: [
        { value: 'auto', label: 'Auto' },
        { value: 'low', label: 'Low' },
      ],
      onSelect: NOOP,
    },
    ...over,
  }
  const { container } = render(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(TimelineScaleProvider, {
        availableWidth: width,
        density: 'medium',
        children: React.createElement(TimelinePlaybackBar, props),
      }),
    ),
  )
  return container
}

const has = (root: HTMLElement, label: string): boolean => root.querySelector(`[aria-label="${label}"]`) !== null
const byId = (root: HTMLElement, id: string): HTMLElement | null => root.querySelector(`[data-testid="${id}"]`)

describe('the measured fit is never wider than the room', () => {
  const FULL_PAUSED = { chip: true, jog: true, step: true, trailing: 'split' } as const
  const FULL_PLAYING = { chip: true, jog: true, step: false, trailing: 'split' } as const

  for (const width of [375, 390]) {
    for (const [name, host] of [
      ['paused', FULL_PAUSED],
      ['playing', FULL_PLAYING],
    ] as const) {
      it(`${width} pt, ${name}: the kept controls fit the container`, () => {
        const { fit, button } = playbackBarMetrics(width, host)
        expect(estimateRowWidth(host, fit, button)).toBeLessThanOrEqual(playbackBarRoom(width))
      })
    }
  }

  it('paused keeps all five buttons at 375 and 390 pt, the buttons shrunk to the size that fits', () => {
    expect(playbackBarMetrics(390, FULL_PAUSED)).toEqual({ fit: { jog: true, step: true }, button: 31, centred: true })
    expect(playbackBarMetrics(375, FULL_PAUSED)).toEqual({ fit: { jog: true, step: true }, button: 30, centred: true })
  })

  it('a width with room keeps the standard 36 pt button', () => {
    expect(playbackBarMetrics(390, FULL_PLAYING).button).toBe(36)
    expect(playbackBarMetrics(500, FULL_PAUSED).button).toBe(36)
  })

  it('where even 30 pt cannot hold all five, the +-10 s leave and the three keep the largest size that fits', () => {
    expect(playbackBarMetrics(320, FULL_PAUSED)).toEqual({ fit: { jog: false, step: true }, button: 32, centred: true })
  })

  it('playing keeps its three buttons at both widths', () => {
    expect(playbackBarFit(375, FULL_PLAYING)).toEqual({ jog: true, step: false })
    expect(playbackBarFit(390, FULL_PLAYING)).toEqual({ jog: true, step: false })
  })

  it('an armed pair still fits 375 with the frame steps gone (the mode withdraws them)', () => {
    const armed = { chip: true, jog: true, step: false, trailing: 'armed' } as const
    const { fit, button } = playbackBarMetrics(375, armed)
    expect(estimateRowWidth(armed, fit, button)).toBeLessThanOrEqual(playbackBarRoom(375))
  })
})

describe('the priced widths of the 1.2x transport (planning#1374)', () => {
    // Hand-summed from the sizes, not from the constants under test: side pill 8 + 40 LIVE + 9 hairline
  // + 32 chip = 89; transport 8 + 5 x round(36 x 1.2) = 8 + 5 x 43 = 223 (the old one was 188); a gap 4.
  const MEASURED_LEFT = 89
  const MEASURED_TRANSPORT_FIVE = 223
  const MEASURED_TRANSPORT_THREE = 137
  // The right pill is now the left pill's twin (Record face + caret at the LIVE and chip widths).
  const MEASURED_TRAILING = MEASURED_LEFT
  const MEASURED_GAP = 4

  it('each group is priced at the width the browser drew', () => {
    expect(leftGroupWidth(true)).toBe(MEASURED_LEFT)
    expect(transportWidth({ jog: true, step: true })).toBe(MEASURED_TRANSPORT_FIVE)
    expect(transportWidth({ jog: false, step: true })).toBe(MEASURED_TRANSPORT_THREE)
    expect(trailingWidth('split')).toBe(MEASURED_TRAILING)
  })

  it('the row sum is the measured sum; identical sides leave no room for all five at 390', () => {
    const host = { chip: true, jog: true, step: true, trailing: 'split' } as const
    expect(estimateRowWidth(host, { jog: true, step: true })).toBe(
      MEASURED_LEFT + MEASURED_TRANSPORT_FIVE + MEASURED_TRAILING + 2 * MEASURED_GAP,
    )
    expect(estimateRowWidth(host, { jog: true, step: true })).toBeGreaterThan(390 - 24)
  })

  it('the transport is 1.2x the old one at a width with room, and fails on the old 188 pt', () => {
    const metrics = playbackBarMetrics(500, { chip: true, jog: true, step: true, trailing: 'split' })
    expect(metrics.button).toBe(36)
    expect(centreButton(metrics.button)).toBe(43)
    expect(transportWidth(metrics.fit, metrics.button)).toBe(223)
    expect((transportWidth(metrics.fit, metrics.button) - 8) / (188 - 8)).toBeCloseTo(1.2, 1)
    expect(CENTRE_GLYPH).toBe(22)
  })
})

describe('what the bar draws at a phone width', () => {
  for (const width of [390, 375]) {
    it(`${width} pt paused: all five buttons are drawn (-10, frame back, play, frame forward, +10)`, () => {
      const root = mountBar(width)
      for (const label of ['Back 10 seconds', 'Forward 10 seconds', 'Previous frame', 'Next frame']) expect(has(root, label), label).toBe(true)
    })
  }

  it('shrunk buttons turn LIVE into an icon that keeps its accessible name', () => {
    const root = mountBar(390)
    // Recorded mode: the leading segment is the go-to-live button, named even without the word.
    expect(root.querySelector('[aria-label="Go to live"]')).not.toBeNull()
    expect(root.textContent).not.toContain('Live')
  })

  it('playing at 375 pt: -10, play, +10 and no frame steps', () => {
    const root = mountBar(375, { paused: false })
    expect(has(root, 'Back 10 seconds')).toBe(true)
    expect(has(root, 'Forward 10 seconds')).toBe(true)
    expect(has(root, 'Previous frame')).toBe(false)
  })

  it('draws ONE row: no overflow button exists', () => {
    const root = mountBar(375)
    expect(root.querySelector('[aria-label="More controls"]')).toBeNull()
  })
})

describe('a held clip at 375 pt keeps Previous / Next clip', () => {
  const clip = { clipHeld: true, onClipPrev: NOOP, onClipNext: NOOP } as const

  it('paused: the clip pair and the frame steps are all drawn', () => {
    const root = mountBar(375, clip)
    expect(has(root, 'Previous clip')).toBe(true)
    expect(has(root, 'Next clip')).toBe(true)
    expect(has(root, 'Previous frame')).toBe(true)
    expect(has(root, 'Next frame')).toBe(true)
  })

  it('playing: the clip pair stays', () => {
    const root = mountBar(375, { ...clip, paused: false })
    expect(has(root, 'Previous clip')).toBe(true)
    expect(has(root, 'Next clip')).toBe(true)
  })

  it('the fit never drops the clip pair at any width the bar can have', () => {
    const host = { chip: true, jog: true, jogIsClip: true, step: true, trailing: 'split' } as const
    for (const width of [256, 300, 375, 390]) expect(playbackBarFit(width, host).jog, String(width)).toBe(true)
    expect(playbackBarFit(375, host)).toEqual({ jog: true, step: true })
    const { fit, button } = playbackBarMetrics(375, host)
    expect(estimateRowWidth(host, fit, button)).toBeLessThanOrEqual(playbackBarRoom(375))
    expect(playbackBarFit(300, host)).toEqual({ jog: true, step: false })
  })
})

describe('a held clip', () => {
  it('turns the +-10 s pair into previous / next clip', () => {
    const onClipPrev = vi.fn()
    const onClipNext = vi.fn()
    const root = mountBar(390, { clipHeld: true, onClipPrev, onClipNext })
    expect(has(root, 'Back 10 seconds')).toBe(false)
    fireEvent.click(root.querySelector('[aria-label="Previous clip"]')!)
    fireEvent.click(root.querySelector('[aria-label="Next clip"]')!)
    expect(onClipPrev).toHaveBeenCalledTimes(1)
    expect(onClipNext).toHaveBeenCalledTimes(1)
  })

  it('with no clip to go to the button is disabled, never absent', () => {
    const root = mountBar(390, { clipHeld: true, onClipPrev: null, onClipNext: vi.fn() })
    expect(root.querySelector('[aria-label="Previous clip"]')!.getAttribute('aria-disabled')).toBe('true')
  })
})

describe('the export split button menu', () => {
  it('lists Snapshot and Training export, and each acts', () => {
    const onMenuAction = vi.fn()
    const openTraining = vi.fn()
    const root = mountBar(390, {
      record: recordBinding({ menu: ['snapshot', 'selectExport'], onMenuAction }),
      trainingCollect: {
        enabled: true,
        render: (view) => {
          React.useEffect(() => {
            view.openRef.current = openTraining
            view.onAvailable(true)
          }, [view])
          return null
        },
      },
    })
    fireEvent.click(byId(root, EXPORT_MORE_TEST_ID)!)
    expect(byId(document.body, `${RECORD_TEST_ID}-snapshot`)).not.toBeNull()
    expect(byId(document.body, TRAINING_ROW_TEST_ID)).not.toBeNull()
    fireEvent.click(byId(document.body, TRAINING_ROW_TEST_ID)!)
    expect(openTraining).toHaveBeenCalledTimes(1)
  })

  it('a held clip keeps the split: the loop is the face and the caret still reaches Snapshot and Training', () => {
    const onMenuAction = vi.fn()
    const openTraining = vi.fn()
    const root = mountBar(390, {
      clipHeld: true,
      clipLoop: { enabled: false, onToggle: NOOP },
      record: recordBinding({ menu: ['snapshot'], onMenuAction }),
      trainingCollect: {
        enabled: true,
        render: (view) => {
          React.useEffect(() => {
            view.openRef.current = openTraining
            view.onAvailable(true)
          }, [view])
          return null
        },
      },
    })
    expect(root.querySelector('[aria-label="Loop this clip, off"]')).not.toBeNull()
    expect(byId(root, EXPORT_MORE_TEST_ID)!.getAttribute('aria-disabled')).not.toBe('true')
    fireEvent.click(byId(root, EXPORT_MORE_TEST_ID)!)
    fireEvent.click(byId(document.body, `${RECORD_TEST_ID}-snapshot`)!)
    expect(onMenuAction).toHaveBeenCalledWith('snapshot')
    fireEvent.click(byId(root, EXPORT_MORE_TEST_ID)!)
    fireEvent.click(byId(document.body, TRAINING_ROW_TEST_ID)!)
    expect(openTraining).toHaveBeenCalledTimes(1)
  })

  it('a bar with no record binding and no training draws no export group', () => {
    const root = mountBar(390, { record: undefined })
    expect(byId(root, EXPORT_MORE_TEST_ID)).toBeNull()
  })
})

describe('the chip shows a speed only where a speed is meaningful', () => {
  const chipText = (root: HTMLElement): string => byId(root, 'playback-bar-chip')!.textContent ?? ''

  it('recorded: speed over quality', () => {
    expect(chipText(mountBar(390))).toContain('1×')
  })

  it('armed selection: no speed line (a rate would move the playhead); quality stands alone', () => {
    const root = mountBar(390, { record: recordBinding({ active: true, kind: 'export' }) })
    expect(chipText(root)).not.toContain('×')
    expect(chipText(root)).toContain('Auto')
  })

  it('the live edge: no speed line either', () => {
    expect(chipText(mountBar(390, { mode: 'live' }))).not.toContain('×')
  })
})

describe('the transport is held at the row centre by two equal side slots (planning#1337)', () => {
  it('draws the start slot, the transport and the end slot in that order, groups inside the slots', () => {
    const root = mountBar(390)
    const start = byId(root, SLOT_START_TEST_ID)!
    const end = byId(root, SLOT_END_TEST_ID)!
    const play = root.querySelector('[aria-label="Play"]')!
    expect(start.contains(byId(root, 'playback-bar-chip'))).toBe(true)
    expect(end.contains(byId(root, RECORD_TEST_ID))).toBe(true)
    expect(start.contains(play)).toBe(false)
    expect(end.contains(play)).toBe(false)
    expect(start.compareDocumentPosition(play) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(play.compareDocumentPosition(end) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('keeps the end slot with nothing on the trailing side, so the half is still held', () => {
    const root = mountBar(390, { record: undefined })
    expect(byId(root, SLOT_END_TEST_ID)).not.toBeNull()
  })
})

describe('the transport centre is geometric whatever the sides hold (planning#1337)', () => {
  const sides = [
    { chip: true, trailing: 'split' },
    { chip: false, trailing: 'split' },
    { chip: true, trailing: 'none' },
    { chip: false, trailing: 'armed' },
  ] as const
  for (const width of [390, 320]) {
    for (const step of [true, false]) {
      for (const side of sides) {
        it(`${width} pt, ${step ? 'paused' : 'playing'}, chip ${side.chip}, ${side.trailing}: no side pushes the centre`, () => {
          const host = { ...side, jog: true, step }
          const { fit, button, centred } = playbackBarMetrics(width, host)
          // The one case centring would cost a control keeps it off-centre (pinned below).
          if (!centred) {
            expect((width === 320 && step && side.chip && side.trailing === 'none') || side.trailing === 'armed').toBe(true)
            return
          }
          // The offset is computed from the widths of the groups actually drawn and the slot.
          expect(playbackBarCentreOffset(width, host, fit, button)).toBe(0)
          expect(playbackBarIsCentred(width, host, fit, button)).toBe(true)
          expect(leftGroupWidth(host.chip, button)).toBeLessThanOrEqual(playbackBarSlotWidth(host, button))
          expect(trailingWidth(host.trailing, button)).toBeLessThanOrEqual(playbackBarSlotWidth(host, button))
        })
      }
    }
  }

  it('a slot is the wider drawn group: an empty or light side does not bind the budget', () => {
    const none = { chip: false, jog: true, step: true, trailing: 'none' } as const
    expect(playbackBarSlotWidth(none, 36)).toBe(leftGroupWidth(false, 36))
    expect(playbackBarSlotWidth({ ...none, chip: true }, 36)).toBe(leftGroupWidth(true, 36))
    expect(playbackBarSlotWidth({ ...none, trailing: 'armed' }, 36)).toBe(trailingWidth('armed', 36))
    expect(sideWidth()).toBe(89)
  })

  it('a slot that does not fit its budget really moves the transport off the centre', () => {
    // 36 pt, all five, chip + split at 390: the slots (99) squeeze the 188 transport out of the middle.
    const host = { chip: true, jog: true, step: true, trailing: 'split' } as const
    expect(playbackBarCentreOffset(390, host, { jog: true, step: true }, 36)).not.toBe(0)
  })

  // What the pre-fit bar (dba7c087, estimate <= room, no symmetry) kept, hard-coded: the number of
  // transport controls each case showed. The centred bar must keep at least as many; the one case it
  // cannot is pinned with its reason.
  const OLD_KEPT = [
    { name: '300, no chip, no trailing, paused', width: 300, host: { chip: false, jog: true, step: true, trailing: 'none' }, old: { jog: true, step: true } },
    { name: '256, no chip, no trailing, playing', width: 256, host: { chip: false, jog: true, step: false, trailing: 'none' }, old: { jog: true, step: false } },
    { name: '256, no chip, no trailing, paused', width: 256, host: { chip: false, jog: true, step: true, trailing: 'none' }, old: { jog: false, step: true } },
    { name: '320, no chip, armed, playing', width: 320, host: { chip: false, jog: true, step: false, trailing: 'armed' }, old: { jog: true, step: false } },
    { name: '390, no chip, armed, paused', width: 390, host: { chip: false, jog: true, step: true, trailing: 'armed' }, old: { jog: true, step: true } },
    { name: '390, chip, split, paused', width: 390, host: { chip: true, jog: true, step: true, trailing: 'split' }, old: { jog: true, step: true } },
    { name: '320, chip, no trailing, paused', width: 320, host: { chip: true, jog: true, step: true, trailing: 'none' }, old: { jog: true, step: true } },
    { name: '300, chip, no trailing, playing (on-demand floor)', width: 300, host: { chip: true, jog: true, step: false, trailing: 'none' }, old: { jog: true, step: false } },
    { name: '375, chip, split, paused', width: 375, host: { chip: true, jog: true, step: true, trailing: 'split' }, old: { jog: false, step: true } },
  ] as const
  const kept = (f: { readonly jog: boolean; readonly step: boolean }): number => (f.jog ? 2 : 0) + (f.step ? 2 : 0)
  for (const c of OLD_KEPT) {
    it(`loses no control the old bar kept: ${c.name}`, () => {
      expect(kept(playbackBarFit(c.width, c.host))).toBeGreaterThanOrEqual(kept(c.old))
    })
  }

  it('320 pt with the chip drawn and nothing trailing keeps all five, off-centre, never fewer', () => {
    // A chip pill on both sides plus five buttons is wider than the 296 pt row, so the centre cannot
    // hold without dropping the +-10 s. A control the plain sum fits is never dropped: the row keeps
    // it at the standard size and the sides take their own widths.
    const host = { chip: true, jog: true, step: true, trailing: 'none' } as const
    expect(playbackBarMetrics(320, host)).toEqual({ fit: { jog: true, step: true }, button: 32, centred: false })
    expect(playbackBarSlotWidths(host, playbackBarMetrics(320, host))).toEqual({
      start: leftGroupWidth(true, 32),
      end: 0,
    })
  })

  it('all five at the standard 36 pt would put a side past its budget at 390 pt, hence the smaller button', () => {
    const host = { chip: true, jog: true, step: true, trailing: 'split' } as const
    expect(playbackBarIsCentred(390, host, { jog: true, step: true }, 36)).toBe(false)
    expect(playbackBarIsCentred(390, host, { jog: true, step: true }, 32)).toBe(false)
    expect(playbackBarIsCentred(390, host, { jog: true, step: true }, 31)).toBe(true)
    expect(playbackBarIsCentred(375, host, { jog: true, step: true }, 30)).toBe(true)
  })

  it('every shrunk size keeps a 44 pt touch target through hitSlop', () => {
    for (const button of [33, 31, 30]) {
      const slop = hitSlopFor(button)
      expect(button + slop.left + slop.right).toBeGreaterThanOrEqual(44)
    }
  })
})
