/**
 * @vitest-environment jsdom
 *
 * planning#1260 (review fixes) — what the compact bar must still reach: Auto in
 * the zoom menu, the More menu's selection / speed / live lock, the bar fitting
 * down to the panel minimum, the dense row's long-press / save / progress, and
 * the motion chip behind Filters.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import { mountScreen } from '../../../../testing/mount.js'
import i18n from '../../../../app/i18n.js'
import { ThemeProvider } from '../../../../theme/theme-provider.js'
import { zoomIndicesByRange, type TimelineBarKind } from '../mock-data.js'
import { TimelineScaleProvider } from '../TimelineScaleProvider.js'
import {
  TimelineCompactBar,
  COMPACT_MORE_TEST_ID,
  COMPACT_ZOOM_VALUE_TEST_ID,
  compactMoreRowTestId,
  compactZoomOptionTestId,
  type TimelineCompactBarProps,
} from '../TimelineCompactBar.js'
import { compactMoreRows, type CompactMoreInput, type CompactMoreRow } from '../compact-more-menu.js'
import { compactBarLayout, compactBarNeededWidth } from '../compact-timeline.js'
import { applyZoomPick, zoomMenuOptions, type ZoomMenuValue } from '../zoom-menu.js'
import { TimelineFilterPanel } from '../TimelineFilterPanel.js'
import { WALL_PANEL_COMPACT_BELOW } from '../../../../grid/wall-panel-size.js'
import { LEGACY_CONTROLS_VIEW } from '../../../../clips/clip-controls.js'
import type { RecordControlBinding } from '../../../../recording/record-control.js'
import { ClusterCard, CLUSTER_DENSE_ROW_TEST_ID, CLUSTER_DENSE_SAVE_TEST_ID } from '../ClusterCard.js'
import type { ObjectEvent, PositionedCluster } from '../event-cluster.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
vi.mock('../../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../../testing/connection-stub.js')).connectionStubModule())
// The kit's anchored menu measures a native anchor; here it is its open content.
vi.mock('../../../ui/AnchoredMenu.js', () => ({
  AnchoredMenu: (p: { visible: boolean; children: React.ReactNode }) =>
    p.visible ? React.createElement('div', null, p.children) : null,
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
  it('degrades in order: day caption, zoom steppers, Clips word', () => {
    const widths = [600, 340, 300, 270]
    const layouts = widths.map((w) => compactBarLayout(w))
    expect(layouts[0]).toEqual({ dayCaption: true, zoomSteppers: true, clipsCaption: true })
    expect(layouts[1]).toEqual({ dayCaption: false, zoomSteppers: true, clipsCaption: true })
    expect(layouts[2]).toEqual({ dayCaption: false, zoomSteppers: false, clipsCaption: true })
    expect(layouts[3]).toEqual({ dayCaption: false, zoomSteppers: false, clipsCaption: false })
  })

  it('an unmeasured bar and the phone portrait width draw everything', () => {
    expect(compactBarLayout(undefined).dayCaption).toBe(true)
    expect(compactBarLayout(390)).toEqual({ dayCaption: true, zoomSteppers: true, clipsCaption: true })
  })

  it('the barest layout fits the narrowest Wall side panel (287) with room to spare', () => {
    const barest = compactBarLayout(287)
    expect(compactBarNeededWidth(barest)).toBeLessThanOrEqual(287)
    expect(compactBarNeededWidth(compactBarLayout(WALL_PANEL_COMPACT_BELOW - 1))).toBeLessThanOrEqual(WALL_PANEL_COMPACT_BELOW - 1)
  })

  it('each step needs less width than the one before it', () => {
    const needs = [600, 340, 300, 270].map((w) => compactBarNeededWidth(compactBarLayout(w)))
    expect([...needs].sort((a, b) => b - a)).toEqual(needs)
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
          onClose: vi.fn(),
        }),
      ),
    )
    fireEvent.click(screen.getByText(i18n.t('v2.theater.filter_motion')))
    expect(onToggleKind).toHaveBeenCalledWith('motion')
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
