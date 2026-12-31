/**
 * @vitest-environment jsdom
 *
 * The timeline's two bars are swapped while a menu is up (planning#1783): the menu's Modal closes instead of leaving the
 * tree, and a picked verb still happens.
 */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

import '../../../../app/i18n.js'
import { dismissClosedModals, modalSpy, resetModalSpy } from '../../../../testing/modal-spy.js'
import { setTestPlatform } from '../../../../testing/platform-control.js'
import { recordBinding } from '../../../../testing/record-binding.js'
import { ThemeProvider } from '../../../../theme/theme-provider.js'
import { zoomIndicesByRange } from '../../../../timeline/zoom-levels.js'
import { COMPACT_BAR_TEST_ID, COMPACT_MORE_TEST_ID } from '../TimelineCompactBar.js'
import { EXPORT_MORE_TEST_ID, SLOT_START_TEST_ID, TRAINING_ROW_TEST_ID } from '../TimelinePlaybackBar.js'
import { TimelineScaleProvider } from '../TimelineScaleProvider.js'
import { resolveTimelineCursor } from '../timeline-cursor.js'
import { TimelineView, type TimelineViewProps } from '../TimelineView.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
vi.mock('react-native', async (importOriginal) =>
  (await import('../../../../testing/modal-spy.js')).modalSpyModule(importOriginal),
)
vi.mock('../../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../../testing/connection-stub.js')).connectionStubModule(),
)
vi.mock('../TimelineFloatingTools.js', () => ({ TimelineFloatingTools: () => null }))
vi.mock('../TimelineLaneHeader.js', () => ({ TimelineLaneHeader: () => null }))
vi.mock('../TimelineCursorLayers.js', () => ({ TimelineCursorLaneDots: () => null, TimelineCursorLine: () => null }))
vi.mock('../HeatmapBar.js', () => ({ HeatmapBar: () => null }))
vi.mock('../../../../timeline/TimelineScroller.js', () => ({ TimelineScroller: () => null }))
vi.mock('../TimelineFaultNotice.js', () => ({ TimelineFaultNotice: () => null }))
vi.mock('../TimelineClipIncompleteNotice.js', () => ({ TimelineClipIncompleteNotice: () => null }))
vi.mock('../TimelineHistoryNotice.js', () => ({ TimelineHistoryNotice: () => null }))
vi.mock('../TimelineScopeNotice.js', () => ({ TimelineScopeNotice: () => null }))
vi.mock('../../clips/ClipsStatusNote.js', () => ({ ClipsStatusNote: () => null }))

beforeEach(() => {
  vi.useFakeTimers()
  setTestPlatform('ios')
  resetModalSpy()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

/** The training control as the bar uses it: it lives in the bar and its sheet opens through the ref. */
const training = { open: vi.fn(), unmounts: 0 }
function Training({ openRef, onAvailable }: { openRef: React.RefObject<(() => void) | null>; onAvailable: (v: boolean) => void }): null {
  React.useEffect(() => {
    openRef.current = training.open
    onAvailable(true)
    return () => {
      openRef.current = null
      training.unmounts += 1
    }
  }, [openRef, onAvailable])
  return null
}

const ZOOM = zoomIndicesByRange()[2]!
const noop = (): void => {}

function props(compact: boolean): TimelineViewProps {
  return {
    compact,
    playback: {
      mode: 'playback',
      rate: 1,
      paused: false,
      loading: false,
      onTogglePause: noop,
      onJogBack: noop,
      onJogForward: noop,
      onSelectRate: noop,
      onGoLive: noop,
      record: recordBinding(),
      trainingCollect: {
        enabled: true,
        render: (slot: never) => React.createElement(Training, slot),
      },
    } as unknown as TimelineViewProps['playback'],
    compactBar: {
      paused: false,
      onTogglePause: noop,
      isLive: false,
      onGoLive: noop,
      dayLabel: 'Today',
      onOpenDay: noop,
      zoomIndex: ZOOM,
      zoomMode: 'fixed',
      zoomEnabled: true,
      onPickZoom: noop,
      onFilter: noop,
      filterActive: false,
      onOpenClips: noop,
      clipsActive: false,
      moreRows: [{ kind: 'action', id: 'selectRange', label: 'Range', onPress: noop }],
    },
    heatmap: { bins: [], cursorFraction: 0 },
    scroller: {} as TimelineViewProps['scroller'],
    scrollerRef: { current: null },
    indicator: { offsetPx: 0, measured: false, cursor: resolveTimelineCursor({ isLive: false }) },
    tools: {} as TimelineViewProps['tools'],
    faults: { faults: [], onRetry: noop, onDismiss: noop },
    history: { visible: false, loading: false, onLoadMore: noop },
    scope: { unknownIds: [], overflowIds: [] },
    onBodyLayout: noop,
  }
}

const element = (compact: boolean): React.ReactElement =>
  React.createElement(
    ThemeProvider,
    null,
    React.createElement(TimelineScaleProvider, { availableWidth: 390, children: React.createElement(TimelineView, props(compact)) }),
  )

const visibles = (): (string | null)[] => screen.queryAllByTestId('modal').map((m) => m.getAttribute('data-visible'))
const openExportMenu = (): void => void fireEvent.click(screen.getByTestId(EXPORT_MORE_TEST_ID))
function openMore(): void {
  fireEvent.click(screen.getByTestId(COMPACT_MORE_TEST_ID))
  act(() => void vi.advanceTimersByTime(20))
}

describe('the bars swapped under an open menu', () => {
  it('the full bar closes its menu and leaves no control behind, nor reopens it on the way back', () => {
    const view = render(element(false))
    openExportMenu()
    expect(visibles()).toEqual(['true'])
    act(() => view.rerender(element(true)))
    expect(visibles()).toEqual(['false'])
    expect(modalSpy.log).not.toContain('unmount')
    expect(screen.queryByTestId(SLOT_START_TEST_ID)).toBeNull()
    expect(screen.getByTestId(COMPACT_BAR_TEST_ID)).toBeTruthy()
    act(() => view.rerender(element(false)))
    expect(visibles()).not.toContain('true')
    expect(screen.getByTestId(SLOT_START_TEST_ID)).toBeTruthy()
  })

  it('a verb picked just before the swap still happens, in a control that is still there', () => {
    training.open.mockClear()
    training.unmounts = 0
    const view = render(element(false))
    openExportMenu()
    fireEvent.click(screen.getByTestId(TRAINING_ROW_TEST_ID))
    act(() => view.rerender(element(true)))
    act(dismissClosedModals)
    expect(training.open).toHaveBeenCalledTimes(1)
    expect(training.unmounts).toBe(0)
  })

  it('the compact bar closes its menu too', () => {
    const view = render(element(true))
    openMore()
    expect(visibles()).toEqual(['true'])
    act(() => view.rerender(element(false)))
    expect(visibles()).toEqual(['false'])
    expect(modalSpy.log).not.toContain('unmount')
    act(() => view.rerender(element(true)))
    expect(visibles()).not.toContain('true')
  })
})
