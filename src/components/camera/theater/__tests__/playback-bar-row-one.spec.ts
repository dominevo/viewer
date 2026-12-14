/**
 * @vitest-environment jsdom
 *
 * The wrapped playback bar's two rows, redrawn (planning#1197):
 *
 *  - row 1: transport · quality chip. The chip is the camera
 *    header's "Auto" selector MOVED here — choice plus the stream served — and
 *    the badge under Play is gone; the header drops its own button meanwhile;
 *  - row 2: LIVE · speed · the capture block (record, snapshot, training).
 *
 * One-row tiers keep today's bar: no chip on row 1, the badge under Play.
 * jsdom has no layout, so which tier was chosen is `playback-bar-fit.spec.ts`;
 * here the two widths of a phone (390 small and medium) stand in for the answers.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import React from 'react'
import { render, cleanup, fireEvent } from '@testing-library/react'
import { CLIP_PLAYBACK_OPTIONS } from '@dominevo/types'
import { resolveClipControls } from '../../../../clips/clip-controls.js'

import { recordBinding } from '../../../../testing/record-binding.js'
import { ThemeProvider, useTheme } from '../../../../theme/theme-provider.js'
import '../../../../app/i18n.js'
import i18n from '../../../../app/i18n.js'
import { TimelineScaleProvider } from '../TimelineScaleProvider.js'
import {
  OVERFLOW_DIVIDER_TEST_ID,
  OVERFLOW_TEST_ID,
  QUALITY_ROW_TEST_ID,
  QUALITY_TEST_ID,
  RECORD_TEST_ID,
  TimelinePlaybackBar,
  type TimelinePlaybackBarProps,
} from '../TimelinePlaybackBar.js'
import { headerQualityButton, playbackBarQualityProps } from '../playback-bar-bindings.js'
import { estimateWidestBar, playbackBarFit } from '../playback-bar-fit.js'
import { scaleForWidth, type ToolbarDensity } from '../timeline-scale-tokens.js'

afterEach(cleanup)

const NOOP = (): void => undefined
const OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'high', label: 'High' },
  { value: 'low', label: 'Low' },
]

interface Mount {
  readonly root: HTMLElement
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
  return { root: container, onSelect, onMenuAction, onQualityMoved }
}

const byId = (root: HTMLElement, id: string): HTMLElement | null =>
  root.querySelector(`[data-testid="${id}"]`)

/** The served-quality badge: its spoken label is "Auto: Low 360p", and the chip's starts with the choice and a full stop. */
const badgeUnderPlay = (root: HTMLElement): HTMLElement | null =>
  root.querySelector(`[aria-label^="${i18n.t('v2.playback.autoProfile', { tier: '', resolution: '' }).split(' ')[0]} "]`)

describe('wrapped, with room (390pt, small): transport · quality', () => {
  it('draws the quality chip, and no badge under Play', () => {
    const { root } = mountBar(390, 'small')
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

  it('a clamped auto (remote route) says "Low (remote)" in warning colour; unclamped says nothing of it', () => {
    const { root } = mountBar(390, 'small', { quality: { value: 'auto', options: OPTIONS, label: 'Auto', onSelect: NOOP, clamped: true } })
    const chip = byId(root, QUALITY_TEST_ID)!
    expect(chip.textContent).toContain('Auto')
    expect(chip.textContent).toContain(i18n.t('v2.theater.qualityRemoteLow'))
    expect(chip.getAttribute('aria-label')).toContain(i18n.t('v2.theater.qualityRemoteLow'))
    cleanup()
    const plain = mountBar(390, 'small')
    expect(byId(plain.root, QUALITY_TEST_ID)!.textContent).not.toContain(i18n.t('v2.theater.qualityRemoteLow'))
  })

  it('the header word carries the remote note only while clamped', () => {
    const remote = (w: string): string => `${w} (remote)`
    const on = headerQualityButton({ quality: 'auto', remoteClamped: true }, false, () => 'Auto', () => 'Auto', remote)
    expect(on.qualityLabel).toBe('Auto (remote)')
    const off = headerQualityButton({ quality: 'high', remoteClamped: false }, false, () => 'High', () => 'HD', remote)
    expect(off.qualityLabel).toBe('High')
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

describe('wrapped row 2: the capture block', () => {
  it('draws record and snapshot as segments, and they call the menu’s handler', () => {
    const { root, onMenuAction } = mountBar(420, 'small')
    fireEvent.click(byId(root, `${RECORD_TEST_ID}-snapshot`)!)
    fireEvent.click(byId(root, RECORD_TEST_ID)!)
    expect(onMenuAction.mock.calls).toEqual([['snapshot'], ['selectExport']])
  })

  it('an armed capture swaps the block for Discard + Accept in place', () => {
    const { root } = mountBar(420, 'small', { record: recordBinding({ active: true, kind: 'capture' }) })
    expect(byId(root, `${RECORD_TEST_ID}-snapshot`)).toBeNull()
  })
})

describe('every other tier carries the selector too (planning#1197)', () => {
  it('390pt medium (the default phone): the quality chip stays on row 1', () => {
    const { root, onQualityMoved } = mountBar(390, 'medium')
    expect(byId(root, QUALITY_TEST_ID)).not.toBeNull()
    expect(badgeUnderPlay(root)).toBeNull()
    expect(onQualityMoved).toHaveBeenLastCalledWith(true)
  })

  it('a wide rail (one row): the selector rides the trailing side, ahead of the record dot', () => {
    const { root } = mountBar(840, 'medium')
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
})

describe('an armed capture on a one-row rung keeps the quality picker reachable', () => {
  const armed = recordBinding({ active: true, kind: 'capture' })

  it('a wide rail: the chip stays on the trailing side beside Discard + Accept, and the header stays without its own', () => {
    const { root, onQualityMoved, onSelect } = mountBar(840, 'medium', { record: armed })
    expect(byId(root, 'playback-bar-record-discard')).not.toBeNull()
    const chip = byId(root, QUALITY_TEST_ID)
    expect(chip).not.toBeNull()
    expect(onQualityMoved).toHaveBeenLastCalledWith(true)
    fireEvent.click(chip!)
    fireEvent.click(document.body.querySelector('[role="menuitem"][aria-label="High"]')!)
    expect(onSelect).toHaveBeenCalledWith('high')
  })

  it('a rung with no room for the chip: it is a row of the overflow menu, still reachable armed', () => {
    const { root, onSelect, onQualityMoved } = mountBar(240, 'small', { canWrap: false, record: armed })
    expect(byId(root, QUALITY_TEST_ID)).toBeNull()
    fireEvent.click(byId(root, OVERFLOW_TEST_ID)!)
    fireEvent.click(document.body.querySelector('[role="menuitem"][aria-label^="Stream quality"]')!)
    fireEvent.click(document.body.querySelector('[role="menuitem"][aria-label="Low"]')!)
    expect(onSelect).toHaveBeenCalledWith('low')
    expect(onQualityMoved).toHaveBeenLastCalledWith(true)
  })

  it('a non-wrap host at 320 and 390 with the selector offered: the rung chosen fits ARMED, the selector stays a menu row', () => {
    for (const width of [320, 390]) {
      const { root, onSelect } = mountBar(width, 'small', { canWrap: false, record: armed })
      const fit = playbackBarFit(width, {
        scale: scaleForWidth(width, 'small'),
        canWrap: false,
        trailingIcon: true,
        canStep: true,
        quality: true,
      })
      expect(estimateWidestBar(fit, width, {
        scale: scaleForWidth(width, 'small'),
        canWrap: false,
        trailingIcon: true,
        canStep: true,
        quality: true,
      }), String(width)).toBeLessThanOrEqual(width)
      // What the bar draws is what the fit allows: the jog goes before the selector does.
      expect(root.querySelector('[aria-label="−10s"]') !== null, `jog ${width}`).toBe(fit.allowJog)
      expect(byId(root, 'playback-bar-record-discard')).not.toBeNull()
      expect(byId(root, OVERFLOW_TEST_ID)).not.toBeNull()
      fireEvent.click(byId(root, OVERFLOW_TEST_ID)!)
      fireEvent.click(document.body.querySelector('[role="menuitem"][aria-label^="Stream quality"]')!)
      fireEvent.click(document.body.querySelector('[role="menuitem"][aria-label="Low"]')!)
      expect(onSelect).toHaveBeenCalledWith('low')
      cleanup()
    }
  })

  it('reports the selector moved only while it is reachable: no selector offered, nothing moved', () => {
    const { onQualityMoved } = mountBar(840, 'medium', { record: armed }, { value: 'auto', options: OPTIONS.slice(0, 1) })
    expect(onQualityMoved).not.toHaveBeenCalledWith(true)
  })
})

/** The warning colour of the live theme, as the DOM spells it. */
function warningRgb(): string {
  let hex = ''
  const Probe = (): null => {
    hex = useTheme().colors.warning
    return null
  }
  const { unmount } = render(React.createElement(ThemeProvider, null, React.createElement(Probe)))
  unmount()
  const n = parseInt(hex.slice(1), 16)
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
}

describe('the overflow menu rows', () => {
  const lower = { autoProfile: null, servedTier: { profile: 'low', requested: 'high' } } as const
  const HIGH = { value: 'high', options: OPTIONS }

  it('a served-lower quality row wears the warning colour; one served as asked does not', () => {
    const warn = warningRgb()
    const bad = mountBar(240, 'small', { canWrap: false, ...lower }, HIGH)
    fireEvent.click(byId(bad.root, OVERFLOW_TEST_ID)!)
    const row = byId(document.body, QUALITY_ROW_TEST_ID)!
    expect(row.textContent).toContain(i18n.t('v2.playback.tier.low'))
    const color = (el: HTMLElement): string => getComputedStyle(el.querySelector('div[dir]') ?? el).color
    expect(color(row)).toBe(warn)
    cleanup()
    const ok = mountBar(
      240,
      'small',
      { canWrap: false, autoProfile: null, servedTier: { profile: 'high', requested: 'high' } },
      HIGH,
    )
    fireEvent.click(byId(ok.root, OVERFLOW_TEST_ID)!)
    expect(color(byId(document.body, QUALITY_ROW_TEST_ID)!)).not.toBe(warn)
  })

  const single = resolveClipControls('present', CLIP_PLAYBACK_OPTIONS.realtimeStream)
  const oneRate = { presence: 'present', controls: { ...single.controls, rates: [1] } } as const

  it('draws no divider when the quality row alone justifies the overflow (a camera with one rate: no speed list)', () => {
    const { root } = mountBar(240, 'small', { canWrap: false, record: undefined, clipControls: oneRate })
    fireEvent.click(byId(root, OVERFLOW_TEST_ID)!)
    expect(byId(document.body, QUALITY_ROW_TEST_ID)).not.toBeNull()
    expect(byId(document.body, OVERFLOW_DIVIDER_TEST_ID)).toBeNull()
  })

  it('keeps the divider between the verbs and the speed list', () => {
    const { root } = mountBar(240, 'small', { canWrap: false })
    fireEvent.click(byId(root, OVERFLOW_TEST_ID)!)
    expect(byId(document.body, OVERFLOW_DIVIDER_TEST_ID)).not.toBeNull()
  })
})

describe('the host path: the header drops its quality button exactly while the bar holds the selector', () => {
  interface HostProps {
    readonly camera: { readonly quality: string } | undefined
    readonly options: typeof OPTIONS
    readonly onSelect: (value: string) => void
    readonly width: number
    readonly over?: Partial<TimelinePlaybackBarProps>
  }

  /** What `TheaterTimeline` does: one `moved` flag, the bindings helpers, the bar. */
  function Host({ camera, options, onSelect, width, over = {} }: HostProps): React.ReactElement {
    const [moved, setMoved] = React.useState(false)
    const header = headerQualityButton(camera, moved, (q) => `label:${q}`, (q) => `badge:${q}`)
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
      autoProfile: { state: 'known', profile: 'low', heightPx: 360 },
      ...playbackBarQualityProps(camera, options, onSelect, (q) => OPTIONS.find((o) => o.value === q)?.label ?? q, setMoved),
      ...over,
    }
    return React.createElement(
      ThemeProvider,
      null,
      React.createElement('span', { 'data-testid': 'header-quality' }, header.qualityLabel ?? ''),
      React.createElement(TimelineScaleProvider, {
        availableWidth: width,
        density: 'medium',
        children: React.createElement(TimelinePlaybackBar, props),
      }),
    )
  }

  const mountHost = (over: Partial<HostProps> = {}): { root: HTMLElement; onSelect: ReturnType<typeof vi.fn> } => {
    const onSelect = vi.fn()
    const { container } = render(
      React.createElement(Host, { camera: { quality: 'auto' }, options: OPTIONS, onSelect, width: 390, ...over }),
    )
    return { root: container, onSelect }
  }
  const headerText = (root: HTMLElement): string => byId(root, 'header-quality')?.textContent ?? 'missing'

  it('the bar holds the selector, so the header shows none — and the chip selects through the header’s handler', () => {
    const { root, onSelect } = mountHost()
    expect(byId(root, QUALITY_TEST_ID)).not.toBeNull()
    expect(headerText(root)).toBe('')
    fireEvent.click(byId(root, QUALITY_TEST_ID)!)
    fireEvent.click(document.body.querySelector('[role="menuitem"][aria-label="High"]')!)
    expect(onSelect).toHaveBeenCalledWith('high')
  })

  it('a single profile leaves nothing to move: the header keeps its button', () => {
    const { root } = mountHost({ options: OPTIONS.slice(0, 1) })
    expect(byId(root, QUALITY_TEST_ID)).toBeNull()
    expect(headerText(root)).toBe('label:auto')
  })

  it('a surface with no single camera mounts no selector and no callback: the header is the host’s own', () => {
    const { root } = mountHost({ camera: undefined })
    expect(byId(root, QUALITY_TEST_ID)).toBeNull()
    expect(headerText(root)).toBe('')
  })

  it('the header takes its button back when the bar unmounts', () => {
    const { root } = mountHost()
    expect(headerText(root)).toBe('')
    cleanup()
    const again = mountHost({ options: OPTIONS.slice(0, 1) })
    expect(headerText(again.root)).toBe('label:auto')
  })
})
