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
import { recordBinding } from '../../../testing/record-binding.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import type { CompactMoreRow } from '../../camera/theater/compact-more-menu.js'
import { COMPACT_MORE_TEST_ID, TimelineCompactBar, compactMoreRowTestId } from '../../camera/theater/TimelineCompactBar.js'
import { TimelineScaleProvider } from '../../camera/theater/TimelineScaleProvider.js'
import { PlaybackBarPopover } from '../../camera/theater/PlaybackBarPopover.js'
import { RECORD_TEST_ID, TimelinePlaybackBar } from '../../camera/theater/TimelinePlaybackBar.js'
import { EventActionMenu } from '../../events/EventActionMenu.js'
import { AnchoredMenu } from '../AnchoredMenu.js'
import { RowsMenu, type RowsMenuRow } from '../RowsMenu.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
const modal = vi.hoisted(() => ({ log: [] as string[], dismiss: [] as (() => void)[] }))

vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-native')>()
  const react = await import('react')
  /** The native window as far as a spec can see it: what `visible` said, and when the component left the tree. */
  function Modal(props: { visible?: boolean; onDismiss?: () => void; children?: React.ReactNode }): React.ReactElement {
    const visible = props.visible !== false
    react.useEffect(() => () => void modal.log.push('unmount'), [])
    react.useEffect(() => void modal.log.push(`visible:${String(visible)}`), [visible])
    if (props.onDismiss !== undefined) modal.dismiss.push(props.onDismiss)
    return react.createElement('div', { 'data-testid': 'modal', 'data-visible': String(visible) }, props.children)
  }
  return { ...actual, Modal }
})
vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)
vi.mock('../../events/use-event-action-rows.js', () => ({
  useEventActionRows: () => [{ id: 'clip', testID: 'row-clip', icon: () => null, label: 'Clip', disabled: false, onPress: () => {} }],
}))

const WIDE = { width: 1440, height: 900 }
const ANCHOR = { x: 300, y: 100, width: 40, height: 40 }

beforeEach(() => {
  vi.useFakeTimers()
  setTestPlatform('ios')
  modal.log.length = 0
  modal.dismiss.length = 0
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

/** iOS says the window is gone. */
function dismissed(): void {
  act(() => modal.dismiss.at(-1)?.())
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
    expect(modal.log).toEqual(['visible:true', 'visible:false'])
    expect(screen.getByTestId(rowId)).toBeTruthy()
  })

  it('draws no Modal before it was ever open', () => {
    render(element(false))
    expect(screen.queryByTestId('modal')).toBeNull()
  })
})

describe('the event menu over the timeline', () => {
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
    expect(modal.log).toEqual(['visible:true', 'visible:false'])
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
    expect(modal.log).not.toContain('unmount')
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
    expect(modal.log).not.toContain('unmount')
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

  it('a speed is applied at once', () => {
    const rate = vi.fn()
    mountBar(noop, rate)
    fireEvent.click(screen.getByLabelText(/speed|1×|1x/i))
    fireEvent.click(screen.getAllByRole('menuitem')[0]!)
    expect(rate).toHaveBeenCalledTimes(1)
  })
})
