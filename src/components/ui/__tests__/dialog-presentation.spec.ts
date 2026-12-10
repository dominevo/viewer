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
 * jsdom has no view controllers, so the refusal itself cannot be reproduced.
 * What CAN be pinned is the mechanism: a dialog that was not reported shown is
 * presented again (a new Modal instance — a new native presentation), and one
 * that was reported shown is left alone. react-native-web reports "shown" on
 * the fade's `animationend`, which jsdom never fires — so every dialog here
 * starts out exactly as a refused presentation does: unreported.
 */
import { afterEach, describe, expect, it } from 'vitest'
import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Modal, Pressable, Text } from 'react-native'

import { setTestPlatform } from '../../../testing/platform-control.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { ConfirmProvider, useNotice } from '../confirm.js'
import { DialogHost, DialogQueueContext, DialogWindow, PRESENT_RETRY_MS } from '../DialogHost.js'
import { createDialogQueue, ROOT_HOST_DEPTH, type DialogQueue } from '../dialog-queue.js'
import '../../../app/i18n.js'

afterEach(() => {
  cleanup()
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
    setTestPlatform('ios')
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
