/**
 * @vitest-environment jsdom
 *
 * The gate the app did not have: **a confirmation that actually gates.**
 *
 * `Alert.alert` is `static alert() {}` in react-native-web 0.21 — an empty
 * function body. So on the browser and the PWA every action behind a
 * confirmation was mute: no dialog opened, no button existed, and the `onPress`
 * that performs the write was never called. Roughly nineteen confirmations
 * across Settings, Exports, notification Rules/Targets and face Review were
 * dead that way, and nothing failed — the operator discovered it because
 * assigning faces to a group from a browser did nothing at all.
 *
 * Nothing tested it because the only spec that drove a confirmation
 * (`face-review-analyze-modal.spec.ts`) stubbed `Alert.alert` and pressed
 * button index 1 itself — the fake supplied exactly the behaviour production
 * did not have.
 *
 * So the claims held down here are the two halves of "it gates":
 *   - a REFUSED confirmation does not run the action;
 *   - an ACCEPTED confirmation runs it — once;
 * asserted by mounting and clicking, under jsdom, on the web platform branch,
 * which is the branch that was broken.
 *
 * The phone draws the SAME dialog — nothing hands off to the system alert any
 * more — so the same two halves are asserted there, and with a sheet open
 * (two hosts mounted) the dialog is still drawn exactly once.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Alert, Pressable, Text } from 'react-native'

import { outwaitDialogHold } from '../../../testing/dialog-hold.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { ConfirmProvider, useConfirm, useNotice } from '../confirm.js'
import { SheetModal } from '../SheetModal.js'
import '../../../app/i18n.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  setTestPlatform('ios')
})

const TITLE = 'Delete the thing?'
const BODY = 'This cannot be undone.'
const CONFIRM_LABEL = 'Delete'
const CANCEL_LABEL = 'Keep'

interface SubjectProps {
  readonly onRun: () => void
}

/**
 * A call site in the exact shape the migrated ones have:
 * `if (!(await confirm(...))) return` — the write is BELOW the gate, so a
 * refused confirmation is indistinguishable from the action never happening.
 */
function Subject({ onRun }: SubjectProps): React.ReactElement {
  const confirm = useConfirm()
  const press = (): void => {
    void (async (): Promise<void> => {
      const ok = await confirm({
        title: TITLE,
        message: BODY,
        confirmLabel: CONFIRM_LABEL,
        cancelLabel: CANCEL_LABEL,
        destructive: true,
      })
      if (!ok) return
      onRun()
    })()
  }
  return React.createElement(
    Pressable,
    { accessibilityRole: 'button', accessibilityLabel: 'open', onPress: press },
    React.createElement(Text, null, 'open'),
  )
}

function mountSubject(onRun: () => void): void {
  render(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(ConfirmProvider, null, React.createElement(Subject, { onRun })),
    ),
  )
}

function press(label: string): void {
  const node = screen.getByText(label)
  act(() => {
    fireEvent.click(node)
  })
}

describe('the confirmation surface on the web platform', () => {
  it('shows a real dialog — the words, not a no-op', async () => {
    setTestPlatform('web')
    mountSubject(() => undefined)

    press('open')

    await waitFor(() => {
      expect(screen.getByText(TITLE)).toBeTruthy()
    })
    expect(screen.getByText(BODY)).toBeTruthy()
    expect(screen.getByText(CONFIRM_LABEL)).toBeTruthy()
    expect(screen.getByText(CANCEL_LABEL)).toBeTruthy()
  })

  it('does NOT run the action when the confirmation is refused', async () => {
    setTestPlatform('web')
    const run = vi.fn()
    mountSubject(run)

    press('open')
    await waitFor(() => {
      expect(screen.getByText(CANCEL_LABEL)).toBeTruthy()
    })
    press(CANCEL_LABEL)

    // The promise resolves on a microtask; give the awaiting call site a turn
    // before claiming it did nothing.
    await act(async () => {
      await Promise.resolve()
    })
    expect(run).not.toHaveBeenCalled()
    expect(screen.queryByText(TITLE)).toBeNull()
  })

  it('runs the action exactly once when the confirmation is accepted', async () => {
    setTestPlatform('web')
    const run = vi.fn()
    mountSubject(run)

    press('open')
    await waitFor(() => {
      expect(screen.getByText(CONFIRM_LABEL)).toBeTruthy()
    })
    press(CONFIRM_LABEL)

    await waitFor(() => {
      expect(run).toHaveBeenCalledTimes(1)
    })
    expect(screen.queryByText(TITLE)).toBeNull()
  })

  it('falls back to the shared Confirm/Cancel wording when a call site names none', async () => {
    setTestPlatform('web')
    function Bare(): React.ReactElement {
      const confirm = useConfirm()
      return React.createElement(
        Pressable,
        { accessibilityRole: 'button', onPress: () => void confirm({ title: TITLE }) },
        React.createElement(Text, null, 'open'),
      )
    }
    render(
      React.createElement(
        ThemeProvider,
        null,
        React.createElement(ConfirmProvider, null, React.createElement(Bare, null)),
      ),
    )

    press('open')

    await waitFor(() => {
      expect(screen.getByText('Confirm')).toBeTruthy()
    })
    expect(screen.getByText('Cancel')).toBeTruthy()
  })

  it('shows a one-button notice, and dismissing it closes it', async () => {
    setTestPlatform('web')
    function Notifier(): React.ReactElement {
      const notice = useNotice()
      return React.createElement(
        Pressable,
        { accessibilityRole: 'button', onPress: () => notice({ title: TITLE, message: BODY }) },
        React.createElement(Text, null, 'open'),
      )
    }
    render(
      React.createElement(
        ThemeProvider,
        null,
        React.createElement(ConfirmProvider, null, React.createElement(Notifier, null)),
      ),
    )

    press('open')
    await waitFor(() => {
      expect(screen.getByText(TITLE)).toBeTruthy()
    })
    // A notice has ONE button: there is nothing to refuse.
    expect(screen.queryByText('Cancel')).toBeNull()

    press('OK')
    await waitFor(() => {
      expect(screen.queryByText(TITLE)).toBeNull()
    })
  })
})

describe.each(['ios', 'android'] as const)('the confirmation surface on a phone (%s)', (os) => {
  it('draws the in-app dialog and never calls the system alert', async () => {
    setTestPlatform(os)
    const systemAlert = vi.spyOn(Alert, 'alert')
    mountSubject(() => undefined)

    press('open')

    await waitFor(() => {
      expect(screen.getByText(TITLE)).toBeTruthy()
    })
    expect(screen.getByText(BODY)).toBeTruthy()
    expect(screen.getByText(CONFIRM_LABEL)).toBeTruthy()
    expect(screen.getByText(CANCEL_LABEL)).toBeTruthy()
    expect(systemAlert).not.toHaveBeenCalled()
  })

  it('does NOT run the action when the confirmation is refused', async () => {
    setTestPlatform(os)
    const run = vi.fn()
    mountSubject(run)

    press('open')
    await waitFor(() => {
      expect(screen.getByText(CANCEL_LABEL)).toBeTruthy()
    })
    await outwaitDialogHold()
    press(CANCEL_LABEL)

    await act(async () => {
      await Promise.resolve()
    })
    expect(run).not.toHaveBeenCalled()
    expect(screen.queryByText(TITLE)).toBeNull()
  })

  it('runs the action exactly once when the confirmation is accepted', async () => {
    setTestPlatform(os)
    const run = vi.fn()
    mountSubject(run)

    press('open')
    await waitFor(() => {
      expect(screen.getByText(CONFIRM_LABEL)).toBeTruthy()
    })
    await outwaitDialogHold()
    press(CONFIRM_LABEL)

    await waitFor(() => {
      expect(run).toHaveBeenCalledTimes(1)
    })
    expect(screen.queryByText(TITLE)).toBeNull()
  })
})

describe('two confirmations requested together', () => {
  it('are asked one after the other, each with its own answer', async () => {
    setTestPlatform('ios')
    const answers: string[] = []
    function Double(): React.ReactElement {
      const confirm = useConfirm()
      const ask = (): void => {
        void confirm({ title: 'First?' }).then((ok) => answers.push(`first:${String(ok)}`))
        void confirm({ title: 'Second?' }).then((ok) => answers.push(`second:${String(ok)}`))
      }
      return React.createElement(
        Pressable,
        { accessibilityRole: 'button', onPress: ask },
        React.createElement(Text, null, 'open'),
      )
    }
    render(
      React.createElement(
        ThemeProvider,
        null,
        React.createElement(ConfirmProvider, null, React.createElement(Double, null)),
      ),
    )

    press('open')
    await waitFor(() => {
      expect(screen.getByText('First?')).toBeTruthy()
    })
    expect(screen.queryByText('Second?')).toBeNull()

    await outwaitDialogHold()
    press('Cancel')
    await waitFor(() => {
      expect(screen.getByText('Second?')).toBeTruthy()
    })
    expect(screen.queryByText('First?')).toBeNull()

    await outwaitDialogHold()
    press('Confirm')
    await waitFor(() => {
      expect(answers).toEqual(['first:false', 'second:true'])
    })
    expect(screen.queryByText('Second?')).toBeNull()
  })
})

describe('a confirmation raised while a sheet is open', () => {
  it('is drawn exactly once — two hosts are mounted, only one answers', async () => {
    setTestPlatform('ios')
    const run = vi.fn()
    // The realistic shape: the SCREEN owns `confirm`, a button inside its
    // sheet calls it. Nothing about the call says which window it came from.
    // WHICH window draws it is not observable under jsdom (no view
    // controllers); `dialog-queue.spec.ts` pins "the last host mounted" and
    // `track-detail-modal-dialogs.spec.ts` pins the host inside the sheet.
    function Screen(): React.ReactElement {
      const confirm = useConfirm()
      const ask = (): void => {
        void confirm({ title: TITLE, confirmLabel: CONFIRM_LABEL }).then((ok) => {
          if (ok) run()
        })
      }
      return React.createElement(SheetModal, {
        visible: true,
        onClose: () => undefined,
        testID: 'host-sheet',
        children: React.createElement(
          Pressable,
          { accessibilityRole: 'button', onPress: ask },
          React.createElement(Text, null, 'open'),
        ),
      })
    }
    render(
      React.createElement(
        ThemeProvider,
        null,
        React.createElement(ConfirmProvider, null, React.createElement(Screen, null)),
      ),
    )

    press('open')
    await waitFor(() => {
      expect(screen.getAllByText(TITLE)).toHaveLength(1)
    })
    await outwaitDialogHold()
    press(CONFIRM_LABEL)
    await waitFor(() => {
      expect(run).toHaveBeenCalledTimes(1)
    })
    expect(screen.queryByText(TITLE)).toBeNull()
  })

  it('moves to the root host when the sheet closes under it — still pending, still answerable', async () => {
    setTestPlatform('ios')
    const answers: boolean[] = []
    function Screen(): React.ReactElement {
      const confirm = useConfirm()
      const [open, setOpen] = React.useState(true)
      const ask = (): void => {
        void confirm({ title: TITLE, confirmLabel: CONFIRM_LABEL }).then((ok) => {
          answers.push(ok)
        })
      }
      return React.createElement(
        React.Fragment,
        null,
        React.createElement(
          Pressable,
          { accessibilityRole: 'button', onPress: () => setOpen(false) },
          React.createElement(Text, null, 'close sheet'),
        ),
        React.createElement(SheetModal, {
          visible: open,
          onClose: () => undefined,
          testID: 'host-sheet',
          children: React.createElement(
            Pressable,
            { accessibilityRole: 'button', onPress: ask },
            React.createElement(Text, null, 'open'),
          ),
        }),
      )
    }
    render(
      React.createElement(
        ThemeProvider,
        null,
        React.createElement(ConfirmProvider, null, React.createElement(Screen, null)),
      ),
    )

    press('open')
    await waitFor(() => {
      expect(screen.getAllByText(TITLE)).toHaveLength(1)
    })

    press('close sheet')
    // The sheet's host is gone with its content …
    await waitFor(() => {
      expect(screen.queryByText('open')).toBeNull()
    })
    // … the question is still on screen, drawn once, and nobody was answered.
    await waitFor(() => {
      expect(screen.getAllByText(TITLE)).toHaveLength(1)
    })
    expect(answers).toEqual([])

    await outwaitDialogHold()
    press(CONFIRM_LABEL)
    await waitFor(() => {
      expect(answers).toEqual([true])
    })
    expect(screen.queryByText(TITLE)).toBeNull()
  })
})
