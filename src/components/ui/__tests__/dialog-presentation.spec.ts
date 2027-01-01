// @vitest-environment jsdom
/**
 * A dialog nobody was shown must not hold the queue (planning#1113).
 *
 * The shape that produces it: a menu — a modal window of its own — whose item
 * raises a notice and closes the menu in the SAME tick. The dialog's window is
 * presented in the commit that dismisses the menu's, and on iOS a presentation
 * made while another is being dismissed can be refused. The dialog then never
 * appears, nobody can answer it, and every later confirm / notice / prompt in
 * the app waits behind it.
 *
 * Android only: iOS presents no native modal at all (planning#1777, the last
 * describe below).
 *
 * jsdom has no view controllers, so the refusal itself cannot be reproduced.
 * What CAN be pinned is the mechanism: a dialog that was not reported shown is
 * presented again (a new Modal instance — a new native presentation), and one
 * that was reported shown is left alone. react-native-web reports "shown" on
 * the fade's `animationend`, which jsdom never fires — so every dialog here
 * starts out exactly as a refused presentation does: unreported.
 *
 * The refusal can also LAST: a notice that arrives while a menu stays open is
 * refused for as long as the menu is up. The retries therefore never end on
 * their own — fast, then slow — and the menu's closing asks at once.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Modal, Pressable, Text } from 'react-native'

import { outwaitDialogHold } from '../../../testing/dialog-hold.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { ConfirmProvider, useNotice } from '../confirm.js'
import {
  DialogHost,
  DialogQueueContext,
  DialogWindow,
  PRESENT_RETRY_MS,
  PRESENT_SLOW_RETRY_MS,
  useDialogBlocker,
} from '../DialogHost.js'
import {
  createDialogQueue,
  FAST_PRESENT_ATTEMPTS,
  ROOT_HOST_DEPTH,
  type DialogQueue,
  type DialogRequest,
} from '../dialog-queue.js'
import '../../../app/i18n.js'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  setTestPlatform('ios')
})

const TITLE = 'Could not share'
const LATER = 'A later question'

function press(label: string): void {
  const node = screen.getByText(label)
  act(() => {
    fireEvent.click(node)
  })
}

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

/**
 * Report the dialog shown the way the platform does: the Modal's `onShow`,
 * which react-native-web raises when its fade ends. jsdom has no
 * `AnimationEvent`, so React listens for the prefixed name.
 */
function reportShown(inside: HTMLElement): void {
  act(() => {
    for (let node: HTMLElement | null = inside; node !== null; node = node.parentElement) {
      fireEvent(node, new Event('webkitAnimationEnd', { bubbles: true }))
    }
  })
}

/** A menu in its own modal window: the item raises a notice and closes it. */
function MenuScreen(): React.ReactElement {
  const notice = useNotice()
  const [open, setOpen] = React.useState(true)
  const choose = (): void => {
    notice({ title: TITLE })
    setOpen(false)
  }
  return React.createElement(
    React.Fragment,
    null,
    React.createElement(
      Pressable,
      { accessibilityRole: 'button', onPress: () => notice({ title: LATER }) },
      React.createElement(Text, null, 'ask later'),
    ),
    open
      ? React.createElement(
          Modal,
          { visible: true, transparent: true },
          React.createElement(
            Pressable,
            { accessibilityRole: 'button', onPress: choose },
            React.createElement(Text, null, 'share'),
          ),
        )
      : null,
  )
}

function mountMenu(): void {
  render(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(ConfirmProvider, null, React.createElement(MenuScreen, null)),
    ),
  )
}

describe('a menu item that raises a dialog and closes the menu in the same tick', () => {
  it('presents the dialog AGAIN while nothing reported it shown, then leaves it alone', async () => {
    setTestPlatform('android')
    mountMenu()

    press('share')
    await waitFor(() => {
      expect(screen.queryByText('share')).toBeNull()
    })
    const first = screen.getByText(TITLE)

    // Unreported: a fresh presentation replaces the one nobody saw.
    await waitFor(
      () => {
        expect(screen.getByText(TITLE)).not.toBe(first)
      },
      { timeout: PRESENT_RETRY_MS * 3 },
    )

    // Reported shown: it stays put.
    const shown = screen.getByText(TITLE)
    reportShown(shown)
    await act(async () => {
      await pause(PRESENT_RETRY_MS * 2)
    })
    expect(screen.getByText(TITLE)).toBe(shown)

    // …and the queue moves on: the next question is asked once this is answered.
    press('ask later')
    expect(screen.queryByText(LATER)).toBeNull()
    press('OK')
    await waitFor(() => {
      expect(screen.getByText(LATER)).toBeTruthy()
    })
  })

  it('does not re-present in a browser, where nothing can refuse a presentation', async () => {
    setTestPlatform('web')
    mountMenu()

    press('share')
    const first = await screen.findByText(TITLE)
    await act(async () => {
      await pause(PRESENT_RETRY_MS * 2)
    })
    expect(screen.getByText(TITLE)).toBe(first)
  })
})

interface HostCall {
  readonly depth: number
}

describe('a window inside a window outranks it, whatever order they mount in', () => {
  it('registers the inner window deeper than the one containing it', () => {
    const calls: HostCall[] = []
    const real = createDialogQueue()
    const queue: DialogQueue = {
      ...real,
      registerHost: (hostId, depth) => {
        calls.push({ depth })
        return real.registerHost(hostId, depth)
      },
    }
    render(
      React.createElement(
        ThemeProvider,
        null,
        React.createElement(
          DialogQueueContext.Provider,
          { value: queue },
          React.createElement(DialogWindow, {
            children: React.createElement(DialogWindow, {
              children: React.createElement(Text, null, 'inner content'),
            }),
          }),
          React.createElement(DialogHost, { root: true }),
        ),
      ),
    )
    // Children-first: the inner window registers BEFORE its parent, the root
    // last — and the order still comes out inner > outer > root.
    expect(calls.map((call) => call.depth)).toEqual([2, 1, ROOT_HOST_DEPTH])
  })
})

interface Harness {
  readonly queue: DialogQueue
  readonly retries: () => number
  readonly slowReports: () => number
  readonly unmount: () => void
}

/** A root host over a real queue, on fake timers, counting what it asks. */
function mountRootHost(extra?: React.ReactElement): Harness {
  vi.useFakeTimers()
  setTestPlatform('android')
  let retries = 0
  let slowReports = 0
  const real = createDialogQueue({
    onSlowRetry: (_head: DialogRequest): void => {
      slowReports += 1
    },
  })
  const queue: DialogQueue = {
    ...real,
    retryPresentation: (id) => {
      retries += 1
      real.retryPresentation(id)
    },
  }
  const view = render(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(
        DialogQueueContext.Provider,
        { value: queue },
        extra,
        React.createElement(DialogHost, { root: true }),
      ),
    ),
  )
  return {
    queue,
    retries: () => retries,
    slowReports: () => slowReports,
    unmount: view.unmount,
  }
}

/**
 * Let `ms` pass, `times` over. One retry per step: the next timer is armed by
 * the render the previous one caused, so each step is flushed on its own.
 */
function advance(ms: number, times = 1): void {
  for (let i = 0; i < times; i += 1) {
    act(() => {
      vi.advanceTimersByTime(ms)
    })
  }
}

function raiseNotice(queue: DialogQueue): void {
  act(() => {
    queue.notice({ title: TITLE, dismissLabel: 'OK' })
  })
}

describe('a presentation refused for longer than the fast retries last', () => {
  it('keeps asking at the slow cadence, and stops once the dialog is shown', () => {
    const host = mountRootHost()
    raiseNotice(host.queue)

    // The fast retries, all refused (nothing reports "shown").
    advance(PRESENT_RETRY_MS, FAST_PRESENT_ATTEMPTS)
    expect(host.queue.getSnapshot().attempt).toBe(FAST_PRESENT_ATTEMPTS)
    expect(host.queue.getSnapshot().cadence).toBe('slow')
    expect(host.slowReports()).toBe(1)

    // Now slow: a fast interval is no longer enough…
    const stuck = screen.getByText(TITLE)
    advance(PRESENT_RETRY_MS)
    expect(host.queue.getSnapshot().attempt).toBe(FAST_PRESENT_ATTEMPTS)
    expect(screen.getByText(TITLE)).toBe(stuck)
    // …a slow one is, again and again — it does not give up.
    advance(PRESENT_SLOW_RETRY_MS - PRESENT_RETRY_MS)
    expect(host.queue.getSnapshot().attempt).toBe(FAST_PRESENT_ATTEMPTS + 1)
    expect(screen.getByText(TITLE)).not.toBe(stuck)
    advance(PRESENT_SLOW_RETRY_MS, 10)
    expect(host.queue.getSnapshot().attempt).toBe(FAST_PRESENT_ATTEMPTS + 11)
    expect(host.slowReports()).toBe(1)

    // The refusal stops: this presentation is reported shown, and stays.
    const shown = screen.getByText(TITLE)
    reportShown(shown)
    advance(PRESENT_SLOW_RETRY_MS, 5)
    expect(host.queue.getSnapshot().attempt).toBe(FAST_PRESENT_ATTEMPTS + 11)
    expect(screen.getByText(TITLE)).toBe(shown)
    expect(vi.getTimerCount()).toBe(0)

    // …and it can be answered, which lets the next question through.
    raiseNotice(host.queue)
    press('OK')
    expect(host.queue.getSnapshot().head?.id).not.toBe(undefined)
    expect(host.queue.getSnapshot().attempt).toBe(0)
  })

  it('a touch on the dialog counts as shown, whatever the platform reported', () => {
    const host = mountRootHost()
    raiseNotice(host.queue)
    const title = screen.getByText(TITLE)
    act(() => {
      const touch = { identifier: 1, target: title, clientX: 1, clientY: 1, force: 1 }
      fireEvent.touchStart(title, { touches: [touch], changedTouches: [touch] })
    })
    advance(PRESENT_SLOW_RETRY_MS, 5)
    expect(host.queue.getSnapshot().attempt).toBe(0)
    expect(screen.getByText(TITLE)).toBe(title)
  })

  it('stops the timer with the answer', () => {
    const host = mountRootHost()
    const idle = vi.getTimerCount()
    raiseNotice(host.queue)
    advance(PRESENT_RETRY_MS, FAST_PRESENT_ATTEMPTS + 1)
    expect(vi.getTimerCount()).toBe(idle + 1)

    press('OK')
    expect(host.queue.getSnapshot().head).toBeUndefined()
    expect(vi.getTimerCount()).toBe(idle)
    const asked = host.retries()
    advance(PRESENT_SLOW_RETRY_MS, 5)
    expect(host.retries()).toBe(asked)
  })

  it('stops the timer when the host unmounts', () => {
    const host = mountRootHost()
    raiseNotice(host.queue)
    advance(PRESENT_RETRY_MS, FAST_PRESENT_ATTEMPTS + 1)
    const asked = host.retries()

    host.unmount()
    expect(vi.getTimerCount()).toBe(0)
    advance(PRESENT_SLOW_RETRY_MS, 5)
    expect(host.retries()).toBe(asked)
    // The question is still pending, for the next host to draw.
    expect(host.queue.getSnapshot().head?.title).toBe(TITLE)
  })
})

interface OpenMenuProps {
  readonly open: boolean
}

/** A menu that hosts no dialog and tells the queue when it closes. */
function OpenMenu({ open }: OpenMenuProps): React.ReactElement | null {
  useDialogBlocker(open)
  return open
    ? React.createElement(Modal, { visible: true, transparent: true }, React.createElement(Text, null, 'menu'))
    : null
}

describe('a notice that arrives while a menu stays open', () => {
  function mountWithMenu(open: boolean): Harness & { readonly setOpen: (next: boolean) => void } {
    let setOpen: (next: boolean) => void = () => undefined
    function Screen(): React.ReactElement {
      const [isOpen, set] = React.useState(open)
      setOpen = set
      return React.createElement(OpenMenu, { open: isOpen })
    }
    const host = mountRootHost(React.createElement(Screen, null))
    return {
      ...host,
      setOpen: (next) => {
        act(() => {
          setOpen(next)
        })
      },
    }
  }

  it('is presented again the moment the menu closes, not at the next slow tick', () => {
    const host = mountWithMenu(true)
    raiseNotice(host.queue)
    // Refused throughout: the menu is up for longer than the fast retries.
    advance(PRESENT_RETRY_MS, FAST_PRESENT_ATTEMPTS)
    advance(PRESENT_SLOW_RETRY_MS)
    const attempt = host.queue.getSnapshot().attempt
    expect(host.queue.getSnapshot().cadence).toBe('slow')
    const stuck = screen.getByText(TITLE)

    host.setOpen(false)
    // No timer advanced: the close itself asked.
    expect(host.queue.getSnapshot().attempt).toBe(attempt + 1)
    expect(host.queue.getSnapshot().cadence).toBe('fast')
    expect(screen.getByText(TITLE)).not.toBe(stuck)

    // Still refused while the menu animates out: fast retries again.
    advance(PRESENT_RETRY_MS)
    expect(host.queue.getSnapshot().attempt).toBe(attempt + 2)
  })

  it('does not re-present a dialog that was shown before the menu closed', () => {
    const host = mountWithMenu(true)
    raiseNotice(host.queue)
    const shown = screen.getByText(TITLE)
    reportShown(shown)
    host.setOpen(false)
    advance(PRESENT_SLOW_RETRY_MS, 3)
    expect(host.queue.getSnapshot().attempt).toBe(0)
    expect(screen.getByText(TITLE)).toBe(shown)
  })

  it('asks nothing when a menu closes with no dialog pending', () => {
    const host = mountWithMenu(true)
    host.setOpen(false)
    expect(host.queue.getSnapshot().attempt).toBe(0)
    expect(host.retries()).toBe(0)
  })
})

/**
 * planning#1777: on a phone the update notice froze the app with nothing on screen. A presentation UIKit refused or lost
 * left a full-screen modal host, or an empty presented controller, taking every touch. A view that is not on screen takes
 * none, so on iOS the dialog is a view of its host's own window and no native modal is ever presented for it.
 */
describe('iOS draws the question in the tree, never as a native modal', () => {
  function mountHost(platform: 'ios' | 'android', queue: DialogQueue): HTMLElement {
    setTestPlatform(platform)
    return render(
      React.createElement(
        ThemeProvider,
        null,
        React.createElement(DialogQueueContext.Provider, { value: queue }, React.createElement(DialogHost, { root: true })),
      ),
    ).container
  }

  // react-native-web portals a `Modal` to the document, outside the rendered container: that is how one is told apart.
  it('draws inside the host window, and on Android still in a Modal', () => {
    const ios = createDialogQueue()
    const container = mountHost('ios', ios)
    raiseNotice(ios)
    expect(container.contains(screen.getByText(TITLE))).toBe(true)
    cleanup()
    const android = createDialogQueue()
    const other = mountHost('android', android)
    raiseNotice(android)
    expect(other.contains(screen.getByText(TITLE))).toBe(false)
  })

  it('counts as shown at once, so nothing is ever presented again', () => {
    vi.useFakeTimers()
    const queue = createDialogQueue()
    const onShown = vi.fn()
    mountHost('ios', queue)
    act(() => {
      void queue.confirm({ title: TITLE, confirmLabel: 'Yes', cancelLabel: 'No', destructive: false, onShown })
    })
    const first = screen.getByText(TITLE)
    expect(onShown).toHaveBeenCalledTimes(1)
    advance(PRESENT_SLOW_RETRY_MS, 5)
    expect(queue.getSnapshot().attempt).toBe(0)
    expect(screen.getByText(TITLE)).toBe(first)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a second question follows the first without waiting out a dismissal', async () => {
    const queue = createDialogQueue()
    mountHost('ios', queue)
    raiseNotice(queue)
    act(() => {
      queue.notice({ title: LATER, dismissLabel: 'OK' })
    })
    await outwaitDialogHold()
    press('OK')
    expect(screen.getByText(LATER)).toBeTruthy()
  })
})
