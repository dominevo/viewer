/**
 * @vitest-environment jsdom
 *
 * A menu closes its Modal before anything takes it off the screen, and an action that opens something else waits for it to
 * be gone (planning#1777). An iOS Modal unmounted while visible can leave a clear controller on top that takes every
 * touch: a possible cause of the camera page that stops answering, not a proven one.
 */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

import { mountScreen } from '../../../testing/mount.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { setTestViewport } from '../../../testing/viewport-control.js'
import { dismissClosedModals, modalSpy, resetModalSpy } from '../../../testing/modal-spy.js'
import { recordBinding } from '../../../testing/record-binding.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { log } from '../../../lib/logger.js'
import type { CompactMoreRow } from '../../camera/theater/compact-more-menu.js'
import { COMPACT_MORE_TEST_ID, TimelineCompactBar, compactMoreRowTestId } from '../../camera/theater/TimelineCompactBar.js'
import { TimelineScaleProvider } from '../../camera/theater/TimelineScaleProvider.js'
import { PlaybackBarPopover } from '../../camera/theater/PlaybackBarPopover.js'
import { RECORD_TEST_ID, TimelinePlaybackBar } from '../../camera/theater/TimelinePlaybackBar.js'
import { EventActionMenu } from '../../events/EventActionMenu.js'
import { AnchoredMenu } from '../AnchoredMenu.js'
import { RowsMenu, type RowsMenuRow } from '../RowsMenu.js'

vi.mock('../../../lib/logger.js', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
vi.mock('react-native', async (importOriginal) =>
  (await import('../../../testing/modal-spy.js')).modalSpyModule(importOriginal),
)
vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)
const eventClip = vi.hoisted(() => vi.fn())
vi.mock('../../events/use-event-action-rows.js', () => ({
  useEventActionRows: () => [{ id: 'clip', testID: 'row-clip', icon: () => null, label: 'Clip', disabled: false, onPress: eventClip }],
}))

const WIDE = { width: 1440, height: 900 }
const ANCHOR = { x: 300, y: 100, width: 40, height: 40 }

beforeEach(() => {
  vi.useFakeTimers()
  setTestPlatform('ios')
  resetModalSpy()
  vi.mocked(log.info).mockClear()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

/** iOS says the window is gone. */
function dismissed(): void {
  act(dismissClosedModals)
}

const modalVisible = (): string | null | undefined => screen.queryByTestId('modal')?.getAttribute('data-visible')
const themed = (node: React.ReactElement): React.ReactElement => React.createElement(ThemeProvider, null, node)
const row = React.createElement('span', { 'data-testid': 'menu-row' }, 'row')

describe.each([
  [
    'AnchoredMenu',
    (open: boolean) => themed(React.createElement(AnchoredMenu, { visible: open, onRequestClose: () => {}, anchor: ANCHOR, children: row })),
    'menu-row',
  ],
  [
    'PlaybackBarPopover',
    (open: boolean) =>
      themed(React.createElement(PlaybackBarPopover, { open, onClose: () => {}, anchorRef: { current: null }, children: () => row })),
    'menu-row',
  ],
] as const)('%s', (_name, element, rowId) => {
  it('closes by saying visible=false, and stays in the tree with its content', () => {
    const view = render(element(true))
    expect(modalVisible()).toBe('true')
    view.rerender(element(false))
    expect(modalVisible()).toBe('false')
    expect(modalSpy.log).toEqual(['visible:true', 'visible:false'])
    expect(screen.getByTestId(rowId)).toBeTruthy()
  })

  it('draws no Modal before it was ever open', () => {
    render(element(false))
    expect(screen.queryByTestId('modal')).toBeNull()
  })
})

describe('the event menu over the timeline', () => {
  it('its clip starts once the menu is gone', () => {
    eventClip.mockClear()
    function Host(): React.ReactElement {
      const [open, setOpen] = React.useState(true)
      return React.createElement(EventActionMenu, {
        visible: open,
        target: { deviceId: 1, cameraName: 'c', startMs: 0, endMs: 1 } as never,
        anchor: ANCHOR,
        onClose: () => setOpen(false),
        highlight: null,
      })
    }
    render(themed(React.createElement(Host)))
    fireEvent.click(screen.getByTestId('row-clip'))
    expect(modalVisible()).toBe('false')
    expect(eventClip).not.toHaveBeenCalled()
    dismissed()
    expect(eventClip).toHaveBeenCalledTimes(1)
  })

  it('closes its Modal instead of leaving the tree with it open', () => {
    const element = (visible: boolean): React.ReactElement =>
      React.createElement(EventActionMenu, {
        visible,
        target: { deviceId: 1, cameraName: 'c', startMs: 0, endMs: 1 } as never,
        anchor: ANCHOR,
        onClose: () => {},
        highlight: null,
      })
    const view = render(themed(element(true)))
    view.rerender(themed(element(false)))
    expect(modalVisible()).toBe('false')
    expect(modalSpy.log).toEqual(['visible:true', 'visible:false'])
  })
})

describe('a rows menu shown as a card', () => {
  function mountCard(rows: readonly RowsMenuRow[]): void {
    setTestViewport(WIDE)
    function Host(): React.ReactElement | null {
      const [open, setOpen] = React.useState(true)
      return React.createElement(RowsMenu, { visible: open, label: 'More', anchor: ANCHOR, rows, onClose: () => setOpen(false) })
    }
    mountScreen(React.createElement(Host))
  }

  it('closes the Modal first; the action starts only once it is gone', () => {
    const run = vi.fn()
    mountCard([{ id: 'open', label: 'Open sheet', onPress: run }])
    fireEvent.click(screen.getByText('Open sheet'))
    expect(modalVisible()).toBe('false')
    expect(modalSpy.log).not.toContain('unmount')
    expect(run).not.toHaveBeenCalled()
    dismissed()
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('an answer is not delayed', () => {
    const run = vi.fn()
    mountCard([{ id: 'one', label: 'One', selected: false, onPress: run }])
    fireEvent.click(screen.getByText('One'))
    expect(run).toHaveBeenCalledTimes(1)
    expect(modalVisible()).toBe('false')
  })
})

describe('the More menu of the compact bar', () => {
  const bar = (rows: readonly CompactMoreRow[]): React.ReactElement =>
    themed(
      React.createElement(TimelineScaleProvider, {
        availableWidth: 390,
        children: React.createElement(TimelineCompactBar, {
          paused: false,
          onTogglePause: () => {},
          isLive: false,
          onGoLive: () => {},
          dayLabel: 'Today',
          onOpenDay: () => {},
          zoomIndex: 0,
          zoomMode: 'fixed',
          zoomEnabled: true,
          onPickZoom: () => {},
          onFilter: () => {},
          filterActive: false,
          onOpenClips: () => {},
          clipsActive: false,
          moreRows: rows,
        }),
      }),
    )
  const openMore = (): void => {
    fireEvent.click(screen.getByTestId(COMPACT_MORE_TEST_ID))
    // The anchor is measured on the next timer.
    act(() => void vi.advanceTimersByTime(20))
  }

  it('an action waits for the menu to be gone; a value is applied at once', () => {
    const action = vi.fn()
    const value = vi.fn()
    render(
      bar([
        { kind: 'action', id: 'selectRange', label: 'Range', onPress: action },
        { kind: 'action', id: 'rate-2', label: 'Twice', selected: false, answer: true, onPress: value },
      ]),
    )
    openMore()
    fireEvent.click(screen.getByTestId(compactMoreRowTestId('rate-2')))
    expect(value).toHaveBeenCalledTimes(1)
    openMore()
    fireEvent.click(screen.getByTestId(compactMoreRowTestId('selectRange')))
    expect(action).not.toHaveBeenCalled()
    dismissed()
    expect(action).toHaveBeenCalledTimes(1)
  })
})

describe('the playback bar menus', () => {
  const noop = (): void => {}
  function mountBar(onMenuAction: (action: string) => void, onSelectRate: (rate: number) => void): void {
    render(
      themed(
        React.createElement(TimelinePlaybackBar, {
          mode: 'playback',
          rate: 1,
          paused: false,
          loading: false,
          onTogglePause: noop,
          onJogBack: noop,
          onJogForward: noop,
          onSelectRate,
          onGoLive: noop,
          record: recordBinding({ menu: ['selectExport', 'deleteRecording'], onMenuAction }),
        }),
      ),
    )
  }

  it('a verb starts after the menu is gone, not in the tick of the press', () => {
    const action = vi.fn()
    mountBar(action, noop)
    fireEvent.click(screen.getByTestId(RECORD_TEST_ID))
    fireEvent.click(screen.getByTestId(`${RECORD_TEST_ID}-selectExport`))
    expect(modalVisible()).toBe('false')
    expect(action).not.toHaveBeenCalled()
    expect(modalSpy.log).not.toContain('unmount')
    dismissed()
    expect(action).toHaveBeenCalledWith('selectExport')
  })

  it('still starts when iOS never reports the dismissal', () => {
    const action = vi.fn()
    mountBar(action, noop)
    fireEvent.click(screen.getByTestId(RECORD_TEST_ID))
    fireEvent.click(screen.getByTestId(`${RECORD_TEST_ID}-deleteRecording`))
    act(() => void vi.advanceTimersByTime(500))
    expect(action).toHaveBeenCalledWith('deleteRecording')
  })

  const pickExport = (): void => {
    fireEvent.click(screen.getByTestId(RECORD_TEST_ID))
    fireEvent.click(screen.getByTestId(`${RECORD_TEST_ID}-selectExport`))
  }

  it('a menu opened again within the dismissal drops the pick, and says so', () => {
    const action = vi.fn()
    mountBar(action, noop)
    pickExport()
    act(() => void vi.advanceTimersByTime(200))
    fireEvent.click(screen.getByTestId(RECORD_TEST_ID))
    act(() => void vi.advanceTimersByTime(1_000))
    // Closed again with nothing picked: the dropped pick must not come back with this close.
    fireEvent.click(screen.getByLabelText(/close menu/i))
    act(() => void vi.advanceTimersByTime(1_000))
    dismissed()
    expect(action).not.toHaveBeenCalled()
    expect(vi.mocked(log.info).mock.calls.filter((call) => call[1] === 'menu pick dropped: the menu was opened again')).toHaveLength(1)
  })

  it('opening a menu with nothing waiting says nothing', () => {
    mountBar(noop, noop)
    fireEvent.click(screen.getByTestId(RECORD_TEST_ID))
    expect(log.info).not.toHaveBeenCalled()
  })

  it('a bar taken off the screen before the delay still starts the pick, once', () => {
    const action = vi.fn()
    mountBar(action, noop)
    pickExport()
    cleanup()
    expect(action).toHaveBeenCalledTimes(1)
    act(() => void vi.advanceTimersByTime(1_000))
    expect(action).toHaveBeenCalledTimes(1)
  })

  it('the dismissal and the stand-in timer together start it once', () => {
    const action = vi.fn()
    mountBar(action, noop)
    pickExport()
    dismissed()
    act(() => void vi.advanceTimersByTime(1_000))
    dismissed()
    expect(action).toHaveBeenCalledTimes(1)
  })

  it('a button swapped while its menu is open closes the Modal and keeps it', () => {
    const element = (active: boolean): React.ReactElement =>
      themed(
        React.createElement(TimelinePlaybackBar, {
          mode: 'playback',
          rate: 1,
          paused: false,
          loading: false,
          onTogglePause: noop,
          onJogBack: noop,
          onJogForward: noop,
          onSelectRate: noop,
          onGoLive: noop,
          record: recordBinding({ menu: ['selectExport', 'deleteRecording'], active }),
        }),
      )
    const view = render(element(false))
    fireEvent.click(screen.getByTestId(RECORD_TEST_ID))
    view.rerender(element(true))
    expect(modalVisible()).toBe('false')
    expect(modalSpy.log).not.toContain('unmount')
  })

  it('a speed is applied at once', () => {
    const rate = vi.fn()
    mountBar(noop, rate)
    fireEvent.click(screen.getByLabelText(/speed|1×|1x/i))
    fireEvent.click(screen.getAllByRole('menuitem')[0]!)
    expect(rate).toHaveBeenCalledTimes(1)
  })
})
