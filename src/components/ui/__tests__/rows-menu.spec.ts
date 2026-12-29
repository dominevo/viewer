/**
 * @vitest-environment jsdom
 *
 * RowsMenu (planning#1632): one menu of rows for the whole app. A sheet from the bottom on a compact window, the card on
 * its button on a wide one; picking an action closes the menu first and runs once it is gone, because iOS refuses to
 * present anything while a sheet is still leaving; picking an answer changes the value at once.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'

import { mountScreen } from '../../../testing/mount.js'
import { deferTimingCallbacks, flushTimingCallbacks } from '../../../testing/native-stubs/reanimated.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { setTestViewport } from '../../../testing/viewport-control.js'
import { LaunchPreferenceRow } from '../../../screens/settings/LaunchPreferenceRow.js'
import { DataListRowMenu } from '../DataListRowMenu.js'
import { RowsMenu, type RowsMenuProps, type RowsMenuRow } from '../RowsMenu.js'
import { SelectRow } from '../SelectRow.js'
import { SheetModal } from '../SheetModal.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

/** Grows only with a popover of content, or a menu whose sheet would cover the picture or the timeline it acts on. */
const ANCHORED: readonly string[] = [
  'src/activity/ActivityPopover.tsx',
  'src/components/camera/theater/TimelineCompactBar.tsx',
  'src/components/camera/theater/use-camera-frame-header.tsx',
  'src/components/events/EventActionMenu.tsx',
  'src/components/ui/RowsMenu.tsx',
  'src/components/ui/selector/SelectorSurface.tsx',
  'src/screens/DeviceInfoButton.tsx',
]
const MENU_ROWS: readonly string[] = [
  'src/apps/ShellSheet.tsx',
  'src/components/camera/theater/TimelineCompactBar.tsx',
  'src/components/camera/theater/use-camera-frame-header.tsx',
  'src/components/events/EventActionMenu.tsx',
  'src/components/ui/FolderSheet.tsx',
  'src/components/ui/RowsMenu.tsx',
  'src/gallery/entries/actions.tsx',
]

const PHONE = { width: 390, height: 844 }
const WIDE = { width: 1440, height: 900 }
const ANCHOR = { x: 300, y: 100, width: 40, height: 40 }

const sheet = (): HTMLElement | null => screen.queryByTestId('m-sheet')
const card = (): HTMLElement | null => screen.queryByTestId('anchored-menu-card')

/** The slide has ended and iOS has had the time a dismissal takes. */
function finishClosing(): void {
  act(() => flushTimingCallbacks())
  act(() => {
    vi.advanceTimersByTime(500)
  })
}

function Host({ rows, anchor = ANCHOR, log, ...rest }: Partial<RowsMenuProps> & { rows: readonly RowsMenuRow[]; log?: string[] }): React.JSX.Element | null {
  const [open, setOpen] = React.useState(true)
  // Mounted only while open, as most callers do.
  if (!open) return null
  return React.createElement(RowsMenu, {
    visible: true,
    label: 'More actions',
    anchor,
    rows,
    testID: 'm',
    onClose: () => {
      log?.push('closed')
      setOpen(false)
    },
    ...rest,
  })
}

const mount = (props: React.ComponentProps<typeof Host>): ReturnType<typeof mountScreen> => mountScreen(React.createElement(Host, props))
const row = (id: string, onPress: () => void = () => undefined, more: object = {}): RowsMenuRow => ({ id, label: id, onPress, ...more })

beforeEach(() => {
  vi.useFakeTimers()
  setTestPlatform('ios')
  setTestViewport(PHONE)
})
afterEach(() => {
  cleanup()
  deferTimingCallbacks(false)
  vi.useRealTimers()
  setTestPlatform('ios')
  setTestViewport(PHONE)
})

describe('how it opens', () => {
  it('a compact window: a sheet titled with the button name, never a card', () => {
    mount({ rows: [row('Share')] })
    expect(sheet()).not.toBeNull()
    expect(card()).toBeNull()
    expect(within(screen.getByTestId('m-sheet')).getByText('More actions')).toBeTruthy()
  })

  it('a phone on its side is compact too', () => {
    setTestViewport({ width: 844, height: 390 })
    mount({ rows: [row('Share')] })
    expect(sheet()).not.toBeNull()
  })

  it('a wide window: the card on the button, never a sheet', () => {
    setTestViewport(WIDE)
    mount({ rows: [row('Share')] })
    expect(card()).not.toBeNull()
    expect(sheet()).toBeNull()
  })

  it('with no button to hang on it is the sheet at every width', () => {
    setTestViewport(WIDE)
    mount({ rows: [row('Share')], anchor: null })
    expect(sheet()).not.toBeNull()
  })

  it('the rows scroll, never stretch the sheet, and are at least 44 points tall', () => {
    mount({ rows: Array.from({ length: 30 }, (_, i) => row(`r${String(i)}`)) })
    const scroller = getComputedStyle(screen.getByTestId('m-rows'))
    expect([scroller.overflowY, scroller.flexGrow, scroller.flexShrink]).toEqual(['auto', '0', '1'])
    const rows = screen.getAllByRole('menuitem')
    expect(rows).toHaveLength(30)
    for (const item of rows) expect(Number.parseFloat(getComputedStyle(item.firstElementChild ?? item).minHeight)).toBeGreaterThanOrEqual(44)
  })

  it('draws headings, second lines, and the ticked answer', () => {
    mount({
      rows: [
        { id: 'h', heading: 'Order' },
        row('Newest', undefined, { selected: true, description: 'Latest first' }),
        row('Oldest', undefined, { selected: false }),
      ],
    })
    expect(screen.getByText('Order')).toBeTruthy()
    expect(screen.getByText('Latest first')).toBeTruthy()
    expect(screen.getAllByRole('radio').map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false'])
  })
})

describe('a pick on the sheet', () => {
  it('runs nothing until the sheet is gone, then closes, then runs once', () => {
    deferTimingCallbacks(true)
    const log: string[] = []
    mount({ log, rows: [row('Share', () => log.push('ran'))] })
    const share = screen.getByRole('menuitem', { name: 'Share' })
    fireEvent.click(share)
    fireEvent.click(share) // an impatient second tap
    act(() => {
      vi.advanceTimersByTime(2000)
    })
    expect(log).toEqual([]) // the slide has not ended
    act(() => flushTimingCallbacks())
    finishClosing()
    expect(log).toEqual(['closed', 'ran'])
  })

  it('what it opens is presented only after the menu has left the screen', () => {
    deferTimingCallbacks(true)
    let sheetWhenRun: HTMLElement | null | undefined
    function Page(): React.JSX.Element {
      const [next, setNext] = React.useState(false)
      const open = (): void => {
        sheetWhenRun = sheet()
        setNext(true)
      }
      return React.createElement(
        React.Fragment,
        null,
        React.createElement(Host, { rows: [row('Rename', open)] }),
        React.createElement(SheetModal, { visible: next, onClose: () => undefined, testID: 'next', children: null, scrimColor: 'transparent', backdropLabel: 'x' }),
      )
    }
    mountScreen(React.createElement(Page))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    expect(screen.queryByTestId('next')).toBeNull()
    finishClosing()
    expect(sheetWhenRun).toBeNull()
    expect(screen.queryByTestId('next')).not.toBeNull()
  })

  it('still runs when its page goes away while it is closing', () => {
    deferTimingCallbacks(true)
    const ran = vi.fn()
    const view = mount({ rows: [row('Share', ran)] })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Share' }))
    expect(ran).not.toHaveBeenCalled()
    view.unmount()
    expect(ran).toHaveBeenCalledTimes(1)
  })

  it('on the web runs inside the press, which the clipboard needs', () => {
    setTestPlatform('web')
    const log: string[] = []
    mount({ log, rows: [row('Copy', () => log.push('ran'))] })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy' }))
    expect(log).toEqual(['closed', 'ran'])
  })

  it('an answer changes the value at once, while the sheet is still leaving, and only once', () => {
    deferTimingCallbacks(true)
    const log: string[] = []
    mount({ log, rows: [row('High', () => log.push('high'), { selected: false }), row('Low', () => log.push('low'), { selected: true })] })
    const high = screen.getByRole('radio', { name: 'High' })
    fireEvent.click(high)
    expect(log).toEqual(['high'])
    expect(sheet()).not.toBeNull()
    fireEvent.click(high)
    finishClosing()
    expect(log).toEqual(['high', 'closed'])
    expect(sheet()).toBeNull()
  })

  it('the close button closes and runs nothing', () => {
    const log: string[] = []
    mount({ log, rows: [row('Share', () => log.push('ran'))] })
    fireEvent.click(within(screen.getByTestId('m-sheet')).getByRole('button', { name: 'Close' }))
    finishClosing()
    expect(log).toEqual(['closed'])
  })
})

describe.each([['sheet', PHONE], ['card', WIDE]] as const)('on the %s', (_name, viewport) => {
  beforeEach(() => setTestViewport(viewport))

  it('a pick closes and runs', () => {
    const log: string[] = []
    mount({ log, rows: [row('Share', () => log.push('ran'))] })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Share' }))
    finishClosing()
    expect(log).toEqual(['closed', 'ran'])
  })

  it('a disabled row neither closes nor runs', () => {
    const log: string[] = []
    mount({ log, rows: [row('Share', () => log.push('ran'), { disabled: true })] })
    const share = screen.getByRole('menuitem', { name: 'Share' })
    expect(share.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(share)
    finishClosing()
    expect(log).toEqual([])
  })

  it('a row that keeps the menu open runs and leaves it up', () => {
    const log: string[] = []
    mount({ log, multiple: true, rows: [row('Labels', () => log.push('ran'), { selected: true, keepOpen: true })] })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Labels' }))
    finishClosing()
    expect(log).toEqual(['ran'])
  })
})

describe('SheetModal.onClosed', () => {
  it('reports once per closing, never on the first mount', () => {
    deferTimingCallbacks(true)
    const onClosed = vi.fn()
    const at = (visible: boolean): React.JSX.Element =>
      React.createElement(SheetModal, { visible, onClosed, onClose: () => undefined, children: null, scrimColor: 'transparent', backdropLabel: 'x' })
    let set: (v: boolean) => void = () => undefined
    function Page(): React.JSX.Element {
      const [visible, setVisible] = React.useState(false)
      set = setVisible
      return at(visible)
    }
    mountScreen(React.createElement(Page))
    finishClosing()
    expect(onClosed).not.toHaveBeenCalled()
    for (const times of [1, 2]) {
      act(() => set(true))
      act(() => flushTimingCallbacks())
      act(() => set(false))
      expect(onClosed).toHaveBeenCalledTimes(times - 1)
      finishClosing()
      finishClosing()
      expect(onClosed).toHaveBeenCalledTimes(times)
    }
  })
})

describe('who opens it, and who draws its pieces without it', () => {
  beforeEach(() => {
    vi.useRealTimers() // the button is measured on a timer
  })

  it.each([
    ['a row menu', React.createElement(DataListRowMenu, { items: [{ id: 'a', label: 'Edit', onPress: () => undefined }], testID: 'open' }), 'Edit'],
    ['a select row', React.createElement(SelectRow, { label: 'Route', options: [{ value: 'a', label: 'Auto' }, { value: 'b', label: 'Local' }], value: 'a', onChange: () => undefined }), 'Local'],
    ['the launch preference', React.createElement(LaunchPreferenceRow), 'Last used'],
  ])('%s is a sheet on a phone and a card on a wide window', async (_name, element, option) => {
    for (const [viewport, isCard] of [[PHONE, false], [WIDE, true]] as const) {
      setTestViewport(viewport)
      const view = mountScreen(element)
      fireEvent.click(screen.getAllByRole('button')[0] as HTMLElement)
      await waitFor(() => expect([...document.querySelectorAll('[role="menuitem"],[role="radio"]')].some((r) => r.textContent === option)).toBe(true))
      expect(card() !== null).toBe(isCard)
      view.unmount()
    }
  })

  /** A file that draws `<Tag`, sources only. */
  const drawing = (tag: string): string[] =>
    execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'src'], { encoding: 'utf8', maxBuffer: 1 << 26 })
      .split('\n')
      .filter((file) => file.endsWith('.tsx') && !file.includes('__tests__'))
      .filter((file) => {
        try {
          return new RegExp(`<${tag}[\\s>]`).test(readFileSync(file, 'utf8'))
        } catch {
          return false // deleted, not yet committed
        }
      })
      .sort()

  it('a card on a button is drawn directly only by content and by menus over a picture or a timeline', () => {
    expect(drawing('AnchoredMenu')).toEqual(ANCHORED)
  })

  it('the event menu that stays a card is the one over the timeline', () => {
    expect(drawing('EventActionMenu')).toEqual(['src/components/camera/theater/camera-card-parts.tsx'])
  })

  it('a menu row is drawn directly only by the menu, by the two sheets of mixed content and by the gallery', () => {
    expect(drawing('MenuRow')).toEqual(MENU_ROWS)
  })
})

describe('a row whose description wraps', () => {
  it('keeps its tick whole', () => {
    mount({ rows: [row('Newest', undefined, { selected: true, description: 'Latest first', testID: 'newest' })] })
    const trailing = screen.getByTestId('newest-row').lastElementChild
    expect(trailing?.querySelector('svg, [data-testid^="stub-"]')).not.toBeNull()
    expect(getComputedStyle(trailing as Element).flexShrink).toBe('0')
    expect(trailing?.tagName).toBe('DIV')
  })
})
