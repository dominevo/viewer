/**
 * @vitest-environment jsdom
 *
 * planning#1260 (review fixes) — what the compact bar must still reach: Auto in
 * the zoom menu, the More menu's selection / speed / live lock, the bar fitting
 * down to the panel minimum, the dense row's long-press / save / progress, and
 * the motion chip behind Filters.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { CAMERA_CARD_PARTS } from '../camera-card-parts.js'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import { mountScreen } from '../../../../testing/mount.js'
import i18n from '../../../../app/i18n.js'
import { ThemeProvider } from '../../../../theme/theme-provider.js'
import { zoomIndicesByRange } from '../../../../timeline/zoom-levels.js'
import type { TimelineBarKind } from '../../../../timeline/activity-filter.js'
import { TimelineScaleProvider } from '../TimelineScaleProvider.js'
import {
  TimelineCompactBar,
  COMPACT_MORE_TEST_ID,
  COMPACT_ZOOM_VALUE_TEST_ID,
  compactMoreRowTestId,
  compactZoomOptionTestId,
  type TimelineCompactBarProps,
} from '../TimelineCompactBar.js'
import { compactMoreRows, withFoldedClips, type CompactMoreInput, type CompactMoreRow } from '../compact-more-menu.js'
import { compactBarLayout, compactBarNeededWidth } from '../compact-timeline.js'
import { applyZoomPick, zoomMenuOptions, type ZoomMenuValue } from '../zoom-menu.js'
import { TimelineFilterPanel } from '../TimelineFilterPanel.js'
import { DRAWER_MIN_WIDTH, PANEL_MIN_WIDTH, WALL_PANEL_COMPACT_BELOW } from '../../../../grid/wall-panel-size.js'
import { LEGACY_CONTROLS_VIEW } from '../../../../clips/clip-controls.js'
import type { RecordControlBinding } from '../../../../recording/record-control.js'
import { ClusterCard, CLUSTER_DENSE_ROW_TEST_ID, CLUSTER_DENSE_SAVE_TEST_ID } from '../../../../timeline/ClusterCard.js'
import type { ObjectEvent, PositionedCluster } from '../../../../timeline/event-cluster.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
vi.mock('../../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../../testing/connection-stub.js')).connectionStubModule())
// The kit's anchored menu measures a native anchor; here it is its open content.
vi.mock('../../../ui/AnchoredMenu.js', () => ({
  AnchoredMenu: function Menu(p: { visible: boolean; children: React.ReactNode; onClosed?: () => void }) {
    // The window is gone as soon as the menu says it is not visible.
    React.useEffect(() => {
      if (!p.visible) p.onClosed?.()
    })
    return p.visible ? React.createElement('div', null, p.children) : null
  },
}))

afterEach(cleanup)

const LADDER = zoomIndicesByRange()

function wrap(node: React.ReactElement): React.ReactElement {
  return React.createElement(
    ThemeProvider,
    null,
    React.createElement(TimelineScaleProvider, { availableWidth: 390, children: node }),
  )
}

function barProps(over: Partial<TimelineCompactBarProps> = {}): TimelineCompactBarProps {
  return {
    paused: false,
    onTogglePause: vi.fn(),
    isLive: false,
    onGoLive: vi.fn(),
    dayLabel: 'Today',
    onOpenDay: vi.fn(),
    zoomIndex: LADDER[2]!,
    zoomMode: 'fixed',
    zoomEnabled: true,
    onPickZoom: vi.fn(),
    onFilter: vi.fn(),
    filterActive: false,
    onOpenClips: vi.fn(),
    clipsActive: false,
    moreRows: [],
    ...over,
  }
}

function record(over: Partial<RecordControlBinding> = {}): RecordControlBinding {
  return {
    kind: 'export',
    menu: ['selectExport', 'snapshot'],
    onMenuAction: vi.fn(),
    spanLabel: '1m',
    active: false,
    durationLabel: '1:00',
    canAccept: true,
    warn: false,
    busy: false,
    onAccept: vi.fn(),
    onDiscard: vi.fn(),
    ...over,
  }
}

const LABELS: CompactMoreInput['labels'] = {
  selectRange: 'Select range',
  accept: 'Save',
  discard: 'Discard',
  speed: 'Playback speed',
  liveLock: 'Live lock',
}

function moreInput(over: Partial<CompactMoreInput> = {}): CompactMoreInput {
  return {
    record: record(),
    clipControls: LEGACY_CONTROLS_VIEW,
    rateOffered: true,
    rate: 1,
    onSelectRate: vi.fn(),
    liveLocked: false,
    onToggleLiveLock: vi.fn(),
    labels: LABELS,
    ...over,
  }
}

function actionRow(rows: readonly CompactMoreRow[], id: string): Extract<CompactMoreRow, { kind: 'action' }> {
  const row = rows.find((r) => r.id === id)
  if (row === undefined || row.kind !== 'action') throw new Error(`no action row ${id}`)
  return row
}

describe('the bar zoom menu', () => {
  it('opens the same preset list as the floating tools, Auto first, and picking Auto reaches the caller', async () => {
    const onPickZoom = vi.fn<(value: ZoomMenuValue) => void>()
    render(wrap(React.createElement(TimelineCompactBar, barProps({ onPickZoom }))))
    fireEvent.click(screen.getByTestId(COMPACT_ZOOM_VALUE_TEST_ID))
    await screen.findByTestId(compactZoomOptionTestId('auto'))
    const options = zoomMenuOptions(i18n.t('v2.theater.zoomAuto'), (key, o) => i18n.t(key, o))
    expect(options[0]?.value).toBe('auto')
    for (const option of options) {
      expect(screen.queryByTestId(compactZoomOptionTestId(option.value)), String(option.value)).not.toBeNull()
    }
    fireEvent.click(screen.getByTestId(compactZoomOptionTestId('auto')))
    expect(onPickZoom).toHaveBeenCalledWith('auto')
  })

  it('applyZoomPick: Auto sets only the mode, a span fixes the mode then the index', () => {
    const calls: string[] = []
    applyZoomPick('auto', (m) => calls.push(`mode:${m}`), (i) => calls.push(`index:${i}`))
    applyZoomPick(3, (m) => calls.push(`mode:${m}`), (i) => calls.push(`index:${i}`))
    expect(calls).toEqual(['mode:auto', 'mode:fixed', 'index:3'])
  })
})

describe('the More menu', () => {
  it('Select range arms the record binding with selectExport', () => {
    const rec = record()
    const rows = compactMoreRows(moreInput({ record: rec }))
    actionRow(rows, 'selectRange').onPress()
    expect(rec.onMenuAction).toHaveBeenCalledWith('selectExport')
  })

  it('is reached through the bar and calls the row', async () => {
    const rec = record()
    const rows = compactMoreRows(moreInput({ record: rec }))
    render(wrap(React.createElement(TimelineCompactBar, barProps({ moreRows: rows }))))
    fireEvent.click(screen.getByTestId(COMPACT_MORE_TEST_ID))
    fireEvent.click(await screen.findByTestId(compactMoreRowTestId('selectRange')))
    expect(rec.onMenuAction).toHaveBeenCalledWith('selectExport')
  })

  it('an armed selection offers Save and Discard instead, on the binding\'s own handlers', () => {
    const rec = record({ active: true })
    const rows = compactMoreRows(moreInput({ record: rec }))
    expect(rows.some((r) => r.id === 'selectRange')).toBe(false)
    actionRow(rows, 'accept').onPress()
    actionRow(rows, 'discard').onPress()
    expect(rec.onAccept).toHaveBeenCalledTimes(1)
    expect(rec.onDiscard).toHaveBeenCalledTimes(1)
  })

  it('Save is inert while the selection cannot be accepted', () => {
    const rows = compactMoreRows(moreInput({ record: record({ active: true, canAccept: false }) }))
    expect(actionRow(rows, 'accept').disabled).toBe(true)
  })

  it('offers the playback speed ladder when recorded, marks the current one, and selects through the same handler', () => {
    const onSelectRate = vi.fn<(rate: number) => void>()
    const rows = compactMoreRows(moreInput({ onSelectRate, rate: 1 }))
    expect(actionRow(rows, 'rate-1').selected).toBe(true)
    actionRow(rows, 'rate-2').onPress()
    expect(onSelectRate).toHaveBeenCalledWith(2)
  })

  it('has no speed rows on a live picture', () => {
    const rows = compactMoreRows(moreInput({ rateOffered: false }))
    expect(rows.some((r) => r.id.startsWith('rate-') || r.id === 'speed')).toBe(false)
  })

  it('toggles the live lock and shows its state', () => {
    const onToggleLiveLock = vi.fn()
    const rows = compactMoreRows(moreInput({ onToggleLiveLock, liveLocked: true }))
    expect(actionRow(rows, 'liveLock').selected).toBe(true)
    actionRow(rows, 'liveLock').onPress()
    expect(onToggleLiveLock).toHaveBeenCalledTimes(1)
  })
})

describe('the bar at the panel minimum', () => {
  const FULL = { dayCaption: true, zoomSteppers: true, clipsCaption: true, clipsInMore: false }
  it('degrades in order: day caption, zoom steppers, Clips word, Clips into More', () => {
    const layouts = [600, 340, 300, 270, 240].map((w) => compactBarLayout(w))
    expect(layouts[0]).toEqual(FULL)
    expect(layouts[1]).toEqual({ ...FULL, dayCaption: false })
    expect(layouts[2]).toEqual({ ...FULL, dayCaption: false, zoomSteppers: false })
    expect(layouts[3]).toEqual({ dayCaption: false, zoomSteppers: false, clipsCaption: false, clipsInMore: false })
    expect(layouts[4]).toEqual({ dayCaption: false, zoomSteppers: false, clipsCaption: false, clipsInMore: true })
  })

  it('an unmeasured bar and the phone portrait width draw everything', () => {
    expect(compactBarLayout(undefined)).toEqual(FULL)
    expect(compactBarLayout(390)).toEqual(FULL)
  })

  it('fits the real minimum widths of the Wall panel and the fill drawer, right padding included', () => {
    for (const width of [PANEL_MIN_WIDTH, DRAWER_MIN_WIDTH, WALL_PANEL_COMPACT_BELOW - 1]) {
      expect(compactBarNeededWidth(compactBarLayout(width)), String(width)).toBeLessThanOrEqual(width)
    }
  })

  it('each step needs less width than the one before it', () => {
    const needs = [600, 340, 300, 270, 240].map((w) => compactBarNeededWidth(compactBarLayout(w)))
    expect([...needs].sort((a, b) => b - a)).toEqual(needs)
    expect(new Set(needs).size).toBe(needs.length)
  })

  it('at the narrowest step Clips is a More row on the same clips toggle; wider, the rows are untouched', () => {
    const onOpen = vi.fn()
    const clips = { label: 'Clips', active: false, onOpen }
    const base = compactMoreRows(moreInput())
    expect(withFoldedClips(base, compactBarLayout(390).clipsInMore, clips)).toBe(base)
    const folded = withFoldedClips(base, compactBarLayout(DRAWER_MIN_WIDTH).clipsInMore, clips)
    actionRow(folded, 'clips').onPress()
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(folded[0]?.id).toBe('clips')
  })
})

describe('the host wires the compact bar', () => {
  it('passes the shared zoom pick and the More rows', () => {
    const host = readFileSync(join(process.cwd(), 'src/components/camera/theater/TheaterTimeline.tsx'), 'utf8')
    expect(host).toContain('onPickZoom: (value) => applyZoomPick(value, handleZoomModeChange, handleZoomIndexChange)')
    expect(host).toContain('moreRows: compactMore')
  })
})

describe('Filters in compact', () => {
  it('the panel the bar opens carries the motion chip, which toggles motion', () => {
    const onToggleKind = vi.fn()
    render(
      wrap(
        React.createElement(TimelineFilterPanel, {
          filter: new Set<TimelineBarKind>(['motion', 'audio']),
          onToggleKind,
          classes: [],
          classFilter: new Set<string>(),
          onToggleClass: vi.fn(),
          onSetClasses: vi.fn(),
          onReset: vi.fn(),
          showUnconfirmed: false,
          onToggleUnconfirmed: vi.fn(),
          onClose: vi.fn(),
        }),
      ),
    )
    fireEvent.click(screen.getByText(i18n.t('v2.theater.filter_motion')))
    expect(onToggleKind).toHaveBeenCalledWith('motion')
  })

  it('carries the Show unconfirmed switch with its sub-line, and it asks for the next value', () => {
    const onToggleUnconfirmed = vi.fn()
    render(
      wrap(
        React.createElement(TimelineFilterPanel, {
          filter: new Set<TimelineBarKind>(['motion', 'audio']),
          onToggleKind: vi.fn(),
          classes: [],
          classFilter: new Set<string>(),
          onToggleClass: vi.fn(),
          onSetClasses: vi.fn(),
          onReset: vi.fn(),
          showUnconfirmed: false,
          onToggleUnconfirmed,
          onClose: vi.fn(),
        }),
      ),
    )
    expect(screen.getByText(i18n.t('v2.discard.filterHint'))).toBeTruthy()
    const host = screen.getByTestId('timeline-show-unconfirmed')
    fireEvent.click(host.querySelector('input') ?? host)
    expect(onToggleUnconfirmed).toHaveBeenCalledWith(true)
  })
})

const EVENT: ObjectEvent = { id: 'e1', deviceId: 5, timestamp: 1_000, className: 'person' }
const CLUSTER: PositionedCluster = {
  id: 'c1',
  events: [EVENT],
  carouselEvents: [EVENT],
  representative: EVENT,
  anchorEvent: EVENT,
  anchorMs: 1_000,
  importantEvent: EVENT,
  classes: ['person'],
  labels: [],
  startMs: 1_000,
  endMs: 1_000,
  topPx: 0,
  heightPx: 30,
}

describe('the dense row', () => {
  const mount = (extra: Partial<React.ComponentProps<typeof ClusterCard>>): void => {
    mountScreen(
      React.createElement(ClusterCard, {
        ...CAMERA_CARD_PARTS,
        cluster: CLUSTER,
        width: 300,
        dense: true,
        onPress: vi.fn(),
        ...extra,
      }),
      {},
    )
  }

  it('a tap seeks the lead event', () => {
    const onPress = vi.fn()
    mount({ onPress })
    fireEvent.click(screen.getByTestId(CLUSTER_DENSE_ROW_TEST_ID))
    expect(onPress).toHaveBeenCalledWith(EVENT)
  })

  it('a long press opens the cluster detail', () => {
    const onOpenDetail = vi.fn()
    vi.useFakeTimers()
    try {
      mount({ onOpenDetail })
      const row = screen.getByTestId(CLUSTER_DENSE_ROW_TEST_ID)
      fireEvent.mouseDown(row)
      vi.advanceTimersByTime(1_000)
      expect(onOpenDetail).toHaveBeenCalledWith(EVENT)
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows a save icon only when saving is offered, and saves without seeking', () => {
    const onPress = vi.fn()
    mount({ onPress })
    expect(screen.queryByTestId(CLUSTER_DENSE_SAVE_TEST_ID)).toBeNull()
    cleanup()
    const onSaveClip = vi.fn()
    mount({ onPress, onSaveClip })
    fireEvent.click(screen.getByTestId(CLUSTER_DENSE_SAVE_TEST_ID))
    expect(onSaveClip).toHaveBeenCalledTimes(1)
    expect(onPress).not.toHaveBeenCalled()
  })

  it('a refused save is inert and says why', () => {
    mount({ onSaveClip: null, saveClipRefusedReason: 'Too long to save' })
    const save = screen.getByTestId(CLUSTER_DENSE_SAVE_TEST_ID)
    expect(save.getAttribute('aria-label')).toBe('Too long to save')
    expect(save.getAttribute('aria-disabled')).toBe('true')
  })
})
