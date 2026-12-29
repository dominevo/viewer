/**
 * @vitest-environment jsdom
 *
 * The quality selector inside the ONE-row bar's chip (planning#1296, which
 * replaced the wrapped two-row bar of planning#1197): the chip is the camera
 * header's "Auto" selector MOVED here — the choice plus the stream served — and
 * its menu holds speed and quality together. The header drops its own button
 * exactly while the chip holds the selector.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import React from 'react'
import { render, cleanup, fireEvent } from '@testing-library/react'

import { recordBinding } from '../../../../testing/record-binding.js'
import { ThemeProvider, useTheme } from '../../../../theme/theme-provider.js'
import '../../../../app/i18n.js'
import i18n from '../../../../app/i18n.js'
import { TimelineScaleProvider } from '../TimelineScaleProvider.js'
import {
  CHIP_TEST_ID as QUALITY_TEST_ID,
  QUALITY_OPTION_TEST_ID,
  TimelinePlaybackBar,
  type TimelinePlaybackBarProps,
} from '../TimelinePlaybackBar.js'
import { headerQualityButton, playbackBarQualityProps } from '../playback-bar-bindings.js'
import type { ToolbarDensity } from '../../../../timeline/timeline-scale-tokens.js'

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

const option = (value: string): HTMLElement | null =>
  document.body.querySelector(`[data-testid="${QUALITY_OPTION_TEST_ID}-${value}"]`)

describe('the chip: choice plus the stream served', () => {
  it('shows the choice AND the stream served, from the badge’s own data', () => {
    const { root } = mountBar(390, 'small')
    const chip = byId(root, QUALITY_TEST_ID)!
    expect(chip.textContent).toContain('Auto')
    // 44 pt has no room for the served rung: the spoken label and the menu carry it.
    expect(chip.getAttribute('aria-label')).toContain(i18n.t('v2.playback.tier.low'))
  })

  it('the chip also carries the speed, above the quality', () => {
    const { root } = mountBar(390, 'small', { rate: 2 })
    const chip = byId(root, QUALITY_TEST_ID)!
    expect(chip.textContent).toContain('2×')
    expect(chip.getAttribute('aria-label')).toContain('Auto')
  })

  it('a clamped auto (remote route) says "Low (remote)"; unclamped says nothing of it', () => {
    const { root } = mountBar(390, 'small', { quality: { value: 'auto', options: OPTIONS, label: 'Auto', onSelect: NOOP, clamped: true } })
    const chip = byId(root, QUALITY_TEST_ID)!
    expect(chip.getAttribute('aria-label')).toContain(i18n.t('v2.theater.qualityRemoteLow'))
    cleanup()
    const plain = mountBar(390, 'small')
    expect(byId(plain.root, QUALITY_TEST_ID)!.textContent).not.toContain(i18n.t('v2.theater.qualityRemoteLow'))
  })

  it('says why the live picture is smaller than chosen, and only then', () => {
    const sentence = i18n.t('v2.live.note.linkSlow')
    const { root } = mountBar(390, 'small', { quality: { value: 'auto', options: OPTIONS, label: 'Auto', onSelect: NOOP, reduced: sentence } })
    expect(byId(root, QUALITY_TEST_ID)!.getAttribute('aria-label')).toContain(sentence)
    cleanup()
    const plain = mountBar(390, 'small')
    expect(byId(plain.root, QUALITY_TEST_ID)!.getAttribute('aria-label')).not.toContain(sentence)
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
    expect(chip.getAttribute('aria-label')).toContain(i18n.t('v2.playback.autoProfilePending'))
    expect(chip.getAttribute('aria-label')).not.toContain(i18n.t('v2.playback.tier.low'))
  })

  it('a fixed choice served as itself says only the choice; served lower, it adds the warm suffix', () => {
    const same = mountBar(
      390,
      'small',
      { autoProfile: null, servedTier: { profile: 'high', requested: 'high' } },
      { value: 'high', options: OPTIONS },
    )
    expect(byId(same.root, QUALITY_TEST_ID)!.textContent).toContain('High')
    cleanup()
    const lower = mountBar(
      390,
      'small',
      { autoProfile: null, servedTier: { profile: 'low', requested: 'high' } },
      { value: 'high', options: OPTIONS },
    )
    const chip = byId(lower.root, QUALITY_TEST_ID)!
    expect(chip.textContent).toContain('High')
    expect(chip.getAttribute('aria-label')).toContain(i18n.t('v2.playback.tier.low'))
  })

  it('the live edge shows the choice and the profile served live', () => {
    const { root } = mountBar(840, 'medium', { mode: 'live' })
    const chip = byId(root, QUALITY_TEST_ID)!
    expect(chip.textContent).toContain('Auto')
    expect(chip.getAttribute('aria-label')).toContain(i18n.t('v2.playback.tier.low'))
  })
})

describe('the chip menu selects through the header’s handler', () => {
  it('opens the quality options and selects', () => {
    const { root, onSelect } = mountBar(390, 'small')
    fireEvent.click(byId(root, QUALITY_TEST_ID)!)
    expect(option('low')).not.toBeNull()
    fireEvent.click(option('low')!)
    expect(onSelect).toHaveBeenCalledWith('low')
  })

  it('the speed choices sit in the same menu as the quality choices', () => {
    const { root } = mountBar(390, 'small')
    fireEvent.click(byId(root, QUALITY_TEST_ID)!)
    expect(option('high')).not.toBeNull()
    expect(document.body.querySelectorAll('[role="menuitem"]').length).toBeGreaterThan(OPTIONS.length)
  })

  it('tells the host it moved the selector, so the header drops its own', () => {
    const { onQualityMoved } = mountBar(390, 'small')
    expect(onQualityMoved).toHaveBeenLastCalledWith(true)
  })

  it('the selector stays reachable while a capture is armed', () => {
    const { root, onSelect, onQualityMoved } = mountBar(390, 'small', {
      record: recordBinding({ active: true, kind: 'capture' }),
    })
    expect(onQualityMoved).toHaveBeenLastCalledWith(true)
    fireEvent.click(byId(root, QUALITY_TEST_ID)!)
    fireEvent.click(option('high')!)
    expect(onSelect).toHaveBeenCalledWith('high')
  })

  it('a single profile is a label, not a choice: the header keeps its button', () => {
    const { onQualityMoved } = mountBar(390, 'small', {}, { value: 'auto', options: OPTIONS.slice(0, 1) })
    expect(onQualityMoved).not.toHaveBeenCalledWith(true)
  })

  it('a bar with no selector binding tells the header nothing', () => {
    const { onQualityMoved } = mountBar(840, 'medium', { quality: undefined })
    expect(onQualityMoved).not.toHaveBeenCalledWith(true)
  })

  it('the served-lower quality row wears the warning colour; one served as asked does not', () => {
    const warn = warningRgb()
    const HIGH = { value: 'high', options: OPTIONS }
    const bad = mountBar(
      390,
      'small',
      { autoProfile: null, servedTier: { profile: 'low', requested: 'high' } },
      HIGH,
    )
    fireEvent.click(byId(bad.root, QUALITY_TEST_ID)!)
    const header = [...document.body.querySelectorAll('div[dir]')].find((el) =>
      (el.textContent ?? '').includes(i18n.t('v2.playback.tier.low')) && getComputedStyle(el).color === warn,
    )
    expect(header).toBeDefined()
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
    fireEvent.click(option('high')!)
    expect(onSelect).toHaveBeenCalledWith('high')
  })

  it('a single profile leaves nothing to move: the header keeps its button', () => {
    const { root } = mountHost({ options: OPTIONS.slice(0, 1) })
    expect(headerText(root)).toBe('label:auto')
  })

  it('a surface with no single camera mounts no selector and no callback: the header is the host’s own', () => {
    const { root } = mountHost({ camera: undefined })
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
