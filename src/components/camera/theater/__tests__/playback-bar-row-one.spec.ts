/**
 * @vitest-environment jsdom
 *
 * The wrapped playback bar's two rows, redrawn (planning#1197):
 *
 *  - row 1: audio switch · transport · quality chip. The chip is the camera
 *    header's "Auto" selector MOVED here — choice plus the stream served — and
 *    the badge under Play is gone; the header drops its own button meanwhile;
 *  - row 2: LIVE · the record actions drawn out as chips · speed.
 *
 * One-row tiers keep today's bar: no audio, no chip, the badge under Play.
 * jsdom has no layout, so which tier was chosen is `playback-bar-fit.spec.ts`;
 * here a width that fits (390 small) and one that does not (390 medium) stand
 * in for the two answers.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import React from 'react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { render, cleanup, fireEvent } from '@testing-library/react'

import { recordBinding } from '../../../../testing/record-binding.js'
import { ThemeProvider } from '../../../../theme/theme-provider.js'
import '../../../../app/i18n.js'
import i18n from '../../../../app/i18n.js'
import { TimelineScaleProvider } from '../TimelineScaleProvider.js'
import {
  AUDIO_TEST_ID,
  OVERFLOW_TEST_ID,
  QUALITY_TEST_ID,
  RECORD_TEST_ID,
  TimelinePlaybackBar,
  type TimelinePlaybackBarProps,
} from '../TimelinePlaybackBar.js'
import type { ToolbarDensity } from '../timeline-scale-tokens.js'

afterEach(cleanup)

const NOOP = (): void => undefined
const OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'high', label: 'High' },
  { value: 'low', label: 'Low' },
]

interface Mount {
  readonly root: HTMLElement
  readonly onToggle: ReturnType<typeof vi.fn>
  readonly onSelect: ReturnType<typeof vi.fn>
  readonly onMenuAction: ReturnType<typeof vi.fn>
  readonly onQualityMoved: ReturnType<typeof vi.fn>
}

function mountBar(
  width: number,
  density: ToolbarDensity,
  over: Partial<TimelinePlaybackBarProps> = {},
  quality: { value: string; options: typeof OPTIONS } = { value: 'auto', options: OPTIONS },
): Mount {
  const onToggle = vi.fn()
  const onSelect = vi.fn()
  const onMenuAction = vi.fn()
  const onQualityMoved = vi.fn()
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
    canWrap: true,
    record: recordBinding({ menu: ['snapshot', 'selectExport'], onMenuAction }),
    audio: { muted: true, onToggle },
    quality: { ...quality, label: quality.options.find((o) => o.value === quality.value)?.label ?? '', onSelect },
    onQualityMoved,
    autoProfile: { state: 'known', profile: 'low', heightPx: 360 },
    ...over,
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
  return { root: container, onToggle, onSelect, onMenuAction, onQualityMoved }
}

const byId = (root: HTMLElement, id: string): HTMLElement | null =>
  root.querySelector(`[data-testid="${id}"]`)

/** The served-quality badge: its spoken label is "Auto: Low 360p", and the chip's starts with the choice and a full stop. */
const badgeUnderPlay = (root: HTMLElement): HTMLElement | null =>
  root.querySelector(`[aria-label^="${i18n.t('v2.playback.autoProfile', { tier: '', resolution: '' }).split(' ')[0]} "]`)

describe('wrapped, with room (390pt, small): audio · transport · quality', () => {
  it('draws the audio switch and the quality chip, and no badge under Play', () => {
    const { root } = mountBar(390, 'small')
    expect(byId(root, AUDIO_TEST_ID)).not.toBeNull()
    const chip = byId(root, QUALITY_TEST_ID)
    expect(chip).not.toBeNull()
    expect(badgeUnderPlay(root)).toBeNull()
  })

  it('the chip shows the choice AND the stream served, from the badge’s own data', () => {
    const { root } = mountBar(390, 'small')
    const chip = byId(root, QUALITY_TEST_ID)!
    expect(chip.textContent).toContain('Auto')
    expect(chip.textContent).toContain(i18n.t('v2.playback.tier.low'))
  })

  it('pending names no rung', () => {
    const { root } = mountBar(390, 'small', { autoProfile: { state: 'pending' } })
    const chip = byId(root, QUALITY_TEST_ID)!
    expect(chip.textContent).toContain('…')
    expect(chip.textContent).not.toContain(i18n.t('v2.playback.tier.low'))
  })

  it('a fixed choice served as itself says only the choice; served lower, it adds the warm suffix', () => {
    const same = mountBar(
      390,
      'small',
      { autoProfile: null, servedTier: { profile: 'high', requested: 'high' } },
      { value: 'high', options: OPTIONS },
    )
    expect(byId(same.root, QUALITY_TEST_ID)!.textContent).toBe('High')
    cleanup()
    const lower = mountBar(
      390,
      'small',
      { autoProfile: null, servedTier: { profile: 'low', requested: 'high' } },
      { value: 'high', options: OPTIONS },
    )
    const text = byId(lower.root, QUALITY_TEST_ID)!.textContent ?? ''
    expect(text).toContain('High')
    expect(text).toContain(i18n.t('v2.playback.tier.low'))
  })

  it('tells the host it moved the selector, so the header drops its own', () => {
    const { onQualityMoved } = mountBar(390, 'small')
    expect(onQualityMoved).toHaveBeenLastCalledWith(true)
  })

  it('the audio switch calls the surface’s own toggle', () => {
    const { root, onToggle } = mountBar(390, 'small')
    fireEvent.click(byId(root, AUDIO_TEST_ID)!)
    expect(onToggle).toHaveBeenCalledTimes(1)
  })

  it('the chip opens the header’s options and selects through the header’s handler', () => {
    const { root, onSelect } = mountBar(390, 'small')
    fireEvent.click(byId(root, QUALITY_TEST_ID)!)
    const row = document.body.querySelector('[role="menuitem"][aria-label="Low"]')
    expect(row).not.toBeNull()
    fireEvent.click(row!)
    expect(onSelect).toHaveBeenCalledWith('low')
  })

  it('a single profile is a label, not a control: no chip, the badge stays under Play', () => {
    const { root } = mountBar(390, 'small', {}, { value: 'auto', options: OPTIONS.slice(0, 1) })
    expect(byId(root, QUALITY_TEST_ID)).toBeNull()
    expect(badgeUnderPlay(root)).not.toBeNull()
  })
})

describe('wrapped row 2: the record actions drawn out', () => {
  it('draws one chip per menu action instead of the dot, and they call the menu’s handler', () => {
    const { root, onMenuAction } = mountBar(390, 'small')
    expect(byId(root, RECORD_TEST_ID)).toBeNull()
    fireEvent.click(byId(root, `${RECORD_TEST_ID}-snapshot`)!)
    fireEvent.click(byId(root, `${RECORD_TEST_ID}-selectExport`)!)
    expect(onMenuAction.mock.calls).toEqual([['snapshot'], ['selectExport']])
  })

  it('an armed capture still shows Discard + Accept and no actions', () => {
    const { root } = mountBar(390, 'small', { record: recordBinding({ active: true, kind: 'capture' }) })
    expect(byId(root, `${RECORD_TEST_ID}-snapshot`)).toBeNull()
  })
})

describe('every other tier carries the selector too (planning#1197)', () => {
  it('390pt medium: no sides fit, so the selector is the first chip of row 2 and no badge hangs under Play', () => {
    const { root, onQualityMoved } = mountBar(390, 'medium')
    expect(byId(root, AUDIO_TEST_ID)).toBeNull()
    expect(byId(root, QUALITY_TEST_ID)).not.toBeNull()
    expect(badgeUnderPlay(root)).toBeNull()
    expect(onQualityMoved).toHaveBeenLastCalledWith(true)
  })

  it('a wide rail (one row): the selector rides the trailing side, ahead of the record dot', () => {
    const { root } = mountBar(840, 'medium')
    expect(byId(root, AUDIO_TEST_ID)).toBeNull()
    const chip = byId(root, QUALITY_TEST_ID)
    const dot = byId(root, RECORD_TEST_ID)
    expect(chip).not.toBeNull()
    expect(dot).not.toBeNull()
    expect(chip!.compareDocumentPosition(dot!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(badgeUnderPlay(root)).toBeNull()
  })

  it('the live edge shows the choice and the profile served live', () => {
    const { root } = mountBar(840, 'medium', { mode: 'live' })
    const text = byId(root, QUALITY_TEST_ID)!.textContent ?? ''
    expect(text).toContain('Auto')
    expect(text).toContain(i18n.t('v2.playback.tier.low'))
  })

  it('a host that cannot wrap and has no room puts the selector INSIDE the overflow menu', () => {
    const { root, onSelect } = mountBar(240, 'small', { canWrap: false })
    expect(byId(root, QUALITY_TEST_ID)).toBeNull()
    fireEvent.click(byId(root, OVERFLOW_TEST_ID)!)
    const row = document.body.querySelector('[role="menuitem"][aria-label^="Stream quality"]')
    expect(row).not.toBeNull()
    fireEvent.click(row!)
    const low = document.body.querySelector('[role="menuitem"][aria-label="Low"]')
    expect(low).not.toBeNull()
    fireEvent.click(low!)
    expect(onSelect).toHaveBeenCalledWith('low')
  })

  it('a bar with no selector binding keeps the badge under Play and tells the header nothing', () => {
    const { root, onQualityMoved } = mountBar(840, 'medium', { quality: undefined })
    expect(byId(root, QUALITY_TEST_ID)).toBeNull()
    expect(badgeUnderPlay(root)).not.toBeNull()
    expect(onQualityMoved).not.toHaveBeenCalledWith(true)
  })

  it('no audio binding, no audio switch — the row-1 slot is simply empty', () => {
    const { root } = mountBar(390, 'small', { audio: undefined })
    expect(byId(root, AUDIO_TEST_ID)).toBeNull()
    expect(byId(root, QUALITY_TEST_ID)).not.toBeNull()
  })
})

describe('the wiring through the timeline and the camera screen', () => {
  const theater = join(__dirname, '..')
  const read = (...p: string[]): string => readFileSync(join(theater, ...p), 'utf8')

  it('the header drops its quality button exactly while the bar holds the selector', () => {
    const src = read('TheaterTimeline.tsx')
    expect(src).toContain('onQualityMoved: setQualityMoved')
    // A surface with NO bar (`transport` false) never mounts the callback, so its header keeps the button.
    expect(src).toMatch(/qualityLabel: \(\s*singleCamera && !qualityMoved/)
    expect(src).toMatch(/qualityBadge: \(\s*singleCamera && !qualityMoved/)
  })

  it('the chip hands the header’s own options and handler to the bar', () => {
    const src = read('TheaterTimeline.tsx')
    expect(src).toMatch(/options: qualityOptions,\s*onSelect: onSelectQuality/)
  })

  it('the audio switch is the camera screen’s ONE mute state', () => {
    const screen = readFileSync(join(theater, '..', '..', '..', 'screens', 'CameraDetailScreen.tsx'), 'utf8')
    expect(screen).toContain('audio={{ muted, onToggle: onToggleMute }}')
    expect(screen.match(/useState\(true\)/g)?.length ?? 0).toBeGreaterThan(0)
    expect(read('TimelinePlaybackBar.tsx')).not.toMatch(/useState<boolean>\(.*mute/i)
  })
})
