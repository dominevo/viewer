/**
 * @vitest-environment jsdom
 *
 * planning#1260 — the Wall's compact timeline: which chrome renders in compact
 * vs full, what the one bar holds and calls, and that the thin day strip and the
 * dense rows exist. The body engine is not forked: compact is a flag on the
 * same `TimelineView`, so the full path is asserted unchanged beside it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import i18n from '../../../../app/i18n.js'
import enLocale from '../../../../../locales/en.json'
import itLocale from '../../../../../locales/it.json'
import { ThemeProvider } from '../../../../theme/theme-provider.js'
import { zoomIndicesByRange } from '../../../../timeline/zoom-levels.js'
import { CAMERA_CARD_PARTS } from '../camera-card-parts.js'
import type { TimelineScrollerProps } from '../../../../timeline/TimelineScroller.js'
import { TimelineScaleProvider } from '../TimelineScaleProvider.js'
import {
  TimelineCompactBar,
  COMPACT_BAR_TEST_ID,
  COMPACT_CLIPS_TEST_ID,
  COMPACT_DAY_TEST_ID,
  COMPACT_FILTERS_TEST_ID,
  COMPACT_LIVE_TEST_ID,
  COMPACT_PLAY_TEST_ID,
  COMPACT_ZOOM_LONGER_TEST_ID,
  COMPACT_ZOOM_SHORTER_TEST_ID,
  COMPACT_ZOOM_VALUE_TEST_ID,
  type TimelineCompactBarProps,
} from '../TimelineCompactBar.js'
import {
  COMPACT_BAR_CONTROLS,
  COMPACT_BAR_HEIGHT,
  COMPACT_ROW_HEIGHT,
  compactCardHeight,
  timelineChromeFor,
} from '../compact-timeline.js'
import {
  HEATMAP_COMPACT_HOUR_LABELS_HEIGHT_PX,
  HEATMAP_COMPACT_TAPE_HEIGHT_PX,
  heatmapCursorGeometry,
} from '../heatmap-cursor.js'
import { clusterCardHeight } from '../../../../timeline/cluster-frame-box.js'
import type { ZoomMenuValue } from '../zoom-menu.js'
import { resolveTimelineCursor } from '../timeline-cursor.js'
import { TimelineView, type TimelineViewProps } from '../TimelineView.js'

const scrollerSeen: { props: TimelineScrollerProps | null } = { props: null }
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

// The pieces TimelineView composes are stubbed to a marker each: this spec is
// about WHICH chrome the view draws, not how each piece draws itself.
vi.mock('../TimelinePlaybackBar.js', () => ({
  TimelinePlaybackBar: () => React.createElement('div', { 'data-testid': 'stub-transport-band' }),
}))
vi.mock('../TimelineFloatingTools.js', () => ({
  TimelineFloatingTools: () => React.createElement('div', { 'data-testid': 'stub-floating-tools' }),
}))
vi.mock('../TimelineLaneHeader.js', () => ({
  TimelineLaneHeader: () => React.createElement('div', { 'data-testid': 'stub-lane-header' }),
}))
vi.mock('../TimelineCursorLayers.js', () => ({
  TimelineCursorLaneDots: () => null,
  TimelineCursorLine: () => null,
}))
vi.mock('../HeatmapBar.js', () => ({
  HeatmapBar: (p: { compact?: boolean }) =>
    React.createElement('div', { 'data-testid': 'stub-heatmap', 'data-compact': String(p.compact === true) }),
}))
vi.mock('../../../../timeline/TimelineScroller.js', () => ({
  TimelineScroller: React.forwardRef(function TimelineScroller(props: TimelineScrollerProps) {
    scrollerSeen.props = props
    return React.createElement('div', { 'data-testid': 'stub-scroller' })
  }),
}))
vi.mock('../TimelineFaultNotice.js', () => ({ TimelineFaultNotice: () => null }))
vi.mock('../TimelineClipIncompleteNotice.js', () => ({ TimelineClipIncompleteNotice: () => null }))
vi.mock('../TimelineHistoryNotice.js', () => ({ TimelineHistoryNotice: () => null }))
vi.mock('../TimelineScopeNotice.js', () => ({ TimelineScopeNotice: () => null }))
vi.mock('../../clips/ClipsStatusNote.js', () => ({ ClipsStatusNote: () => null }))

afterEach(cleanup)

const LADDER = zoomIndicesByRange()
const label = (key: string): string => i18n.t(key)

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

function wrap(node: React.ReactElement): React.ReactElement {
  return React.createElement(
    ThemeProvider,
    null,
    React.createElement(TimelineScaleProvider, { availableWidth: 390, children: node }),
  )
}

function viewProps(over: Partial<TimelineViewProps> = {}): TimelineViewProps {
  return {
    playback: {
      mode: 'playback',
      rate: 1,
      paused: false,
      loading: false,
      onTogglePause: vi.fn(),
      onJogBack: vi.fn(),
      onJogForward: vi.fn(),
      onSelectRate: vi.fn(),
      onGoLive: vi.fn(),
    },
    heatmap: { bins: [], cursorFraction: 0 },
    scroller: {
      topMs: 0,
      zoomIndex: LADDER[2]!,
      dayWindow: { from: 0, to: 1 },
      clusters: [],
      activity: { recording: [], motion: [], audio: [] },
      showMotionLane: true,
      showAudioLane: true,
      cardWidth: 200,
      viewportHeight: 300,
      indicatorOffsetPx: 0,
      isLive: false,
      onScroll: vi.fn(),
      onClusterPress: vi.fn(),
      hideActivity: false,
    },
    scrollerRef: { current: null },
    indicator: { offsetPx: 0, measured: false, cursor: resolveTimelineCursor({ isLive: false }) },
    tools: {
      zoomIndex: LADDER[2]!,
      zoomMode: 'fixed',
      onZoomIndexChange: vi.fn(),
      onZoomModeChange: vi.fn(),
      zoomEnabled: true,
      onFilter: vi.fn(),
      onOpenClips: vi.fn(),
      clipsActive: false,
      filterActive: false,
      zoneActive: false,
    },
    faults: { faults: [], onRetry: vi.fn(), onDismiss: vi.fn() },
    history: { visible: false, loading: false, onLoadMore: vi.fn() },
    scope: { unknownIds: [], overflowIds: [] },
    onBodyLayout: vi.fn(),
    ...over,
  }
}

describe('the chrome table', () => {
  it('compact drops the transport band, floating tools, lane header and training; full keeps all', () => {
    expect(timelineChromeFor(true)).toEqual({
      transportBand: false,
      compactBar: true,
      floatingTools: false,
      laneHeader: false,
    })
    expect(timelineChromeFor(false)).toEqual({
      transportBand: true,
      compactBar: false,
      floatingTools: true,
      laneHeader: true,
    })
  })

  it('the bar holds exactly play, LIVE, day, zoom, Filters, Clips', () => {
    expect(COMPACT_BAR_CONTROLS).toEqual(['play', 'live', 'day', 'zoom', 'filters', 'clips'])
  })
})

describe('TimelineView, what a card draws', () => {
  it('hands the scroller the camera picture, the event menu and the clip progress', () => {
    render(wrap(React.createElement(TimelineView, viewProps())))
    const { renderThumb, renderHoldMenu, renderClipProgress } = scrollerSeen.props ?? {}
    expect({ renderThumb, renderHoldMenu, renderClipProgress }).toEqual(CAMERA_CARD_PARTS)
  })
})

describe('TimelineView, compact vs full', () => {
  it('full: transport band, floating tools, lane header and a full-height strip; no compact bar', () => {
    render(wrap(React.createElement(TimelineView, viewProps({ compactBar: barProps() }))))
    expect(screen.queryByTestId('stub-transport-band')).not.toBeNull()
    expect(screen.queryByTestId('stub-floating-tools')).not.toBeNull()
    expect(screen.queryByTestId(COMPACT_BAR_TEST_ID)).toBeNull()
    expect(screen.getByTestId('stub-heatmap').getAttribute('data-compact')).toBe('false')
  })

  it('compact: only the one bar, a thin strip, the same scroller; band and tools are gone', () => {
    render(wrap(React.createElement(TimelineView, viewProps({ compact: true, compactBar: barProps() }))))
    expect(screen.queryByTestId(COMPACT_BAR_TEST_ID)).not.toBeNull()
    expect(screen.queryByTestId('stub-transport-band')).toBeNull()
    expect(screen.queryByTestId('stub-floating-tools')).toBeNull()
    expect(screen.queryByTestId('stub-lane-header')).toBeNull()
    expect(screen.getByTestId('stub-heatmap').getAttribute('data-compact')).toBe('true')
    expect(screen.queryByTestId('stub-scroller')).not.toBeNull()
  })
})

describe('TimelineCompactBar', () => {
  it('draws the six controls', () => {
    render(wrap(React.createElement(TimelineCompactBar, barProps())))
    for (const id of [
      COMPACT_PLAY_TEST_ID,
      COMPACT_LIVE_TEST_ID,
      COMPACT_DAY_TEST_ID,
      COMPACT_ZOOM_SHORTER_TEST_ID,
      COMPACT_ZOOM_VALUE_TEST_ID,
      COMPACT_ZOOM_LONGER_TEST_ID,
      COMPACT_FILTERS_TEST_ID,
      COMPACT_CLIPS_TEST_ID,
    ]) {
      expect(screen.queryByTestId(id), id).not.toBeNull()
    }
    expect(screen.getByText('Today')).toBeTruthy()
    expect(COMPACT_BAR_HEIGHT).toBeGreaterThanOrEqual(36)
    expect(COMPACT_BAR_HEIGHT).toBeLessThanOrEqual(44)
  })

  it('every control calls the same callback the full chrome calls', () => {
    const p = barProps()
    render(wrap(React.createElement(TimelineCompactBar, p)))
    fireEvent.click(screen.getByTestId(COMPACT_PLAY_TEST_ID))
    fireEvent.click(screen.getByTestId(COMPACT_LIVE_TEST_ID))
    fireEvent.click(screen.getByTestId(COMPACT_DAY_TEST_ID))
    fireEvent.click(screen.getByTestId(COMPACT_FILTERS_TEST_ID))
    fireEvent.click(screen.getByTestId(COMPACT_CLIPS_TEST_ID))
    expect(p.onTogglePause).toHaveBeenCalledTimes(1)
    expect(p.onGoLive).toHaveBeenCalledTimes(1)
    expect(p.onOpenDay).toHaveBeenCalledTimes(1)
    expect(p.onFilter).toHaveBeenCalledTimes(1)
    expect(p.onOpenClips).toHaveBeenCalledTimes(1)
  })

  it('zoom − and + each pick a step of the ladder, in opposite directions', () => {
    const onPickZoom = vi.fn<(value: ZoomMenuValue) => void>()
    render(wrap(React.createElement(TimelineCompactBar, barProps({ onPickZoom }))))
    fireEvent.click(screen.getByTestId(COMPACT_ZOOM_SHORTER_TEST_ID))
    fireEvent.click(screen.getByTestId(COMPACT_ZOOM_LONGER_TEST_ID))
    const calls = onPickZoom.mock.calls.map((c) => c[0])
    expect(calls).toHaveLength(2)
    expect(calls[0]).not.toBe(calls[1])
  })

  it('at the live edge LIVE states it and does not offer the jump', () => {
    const p = barProps({ isLive: true })
    render(wrap(React.createElement(TimelineCompactBar, p)))
    fireEvent.click(screen.getByTestId(COMPACT_LIVE_TEST_ID))
    expect(p.onGoLive).not.toHaveBeenCalled()
  })

  it('names play when paused', () => {
    render(wrap(React.createElement(TimelineCompactBar, barProps({ paused: true }))))
    expect(screen.getByLabelText(label('v2.streamBar.play'))).toBeTruthy()
  })

  it('every label it uses has an English and an Italian string', () => {
    const get = (root: unknown, key: string): unknown =>
      key
        .split('.')
        .reduce<unknown>((o, k) => (typeof o === 'object' && o !== null && k in o ? Reflect.get(o, k) : undefined), root)
    for (const key of [
      'v2.streamBar.play',
      'v2.streamBar.pause',
      'v2.theater.live',
      'v2.theater.goToLive',
      'v2.theater.selectDate',
      'v2.theater.zoomShorter',
      'v2.theater.zoomLonger',
      'v2.theater.zoomRange',
      'v2.theater.zoomAuto',
      'v2.theater.filterTitle',
      'v2.clips.title',
      'v2.library.moreActions',
      'v2.playback.speed',
      'v2.theater.compactMore.selectRange',
      'v2.theater.compactMore.liveLock',
    ]) {
      expect(typeof get(enLocale, key), `en ${key}`).toBe('string')
      expect(typeof get(itLocale, key), `it ${key}`).toBe('string')
    }
  })
})

describe('the thin strip and the dense rows', () => {
  it('the compact strip is about 30 tall and well under the full one', () => {
    const full = heatmapCursorGeometry()
    const compact = heatmapCursorGeometry(true)
    expect(compact.stripHeightPx).toBeGreaterThanOrEqual(28)
    expect(compact.stripHeightPx).toBeLessThanOrEqual(32)
    expect(compact.stripHeightPx).toBeLessThan(full.stripHeightPx)
    expect(compact.markerHeightPx).toBe(HEATMAP_COMPACT_TAPE_HEIGHT_PX + 2 * compact.bandInsetPx)
    expect(compact.stripHeightPx).toBe(compact.markerHeightPx + HEATMAP_COMPACT_HOUR_LABELS_HEIGHT_PX)
  })

  it('a compact card is one 30pt row; a full card is the gallery panel', () => {
    expect(COMPACT_ROW_HEIGHT).toBe(30)
    expect(compactCardHeight(300)).toBe(COMPACT_ROW_HEIGHT)
    expect(compactCardHeight(0)).toBe(0)
    expect(clusterCardHeight(300)).toBeGreaterThan(COMPACT_ROW_HEIGHT * 3)
  })
})
