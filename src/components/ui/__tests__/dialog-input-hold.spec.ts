// @vitest-environment jsdom
/**
 * A question drawn in the tree (iOS) appears at once, under a finger that may be aimed at something else, and a queued
 * one swaps in under the finger that answered the previous one (planning#1777). So each question takes no answer for
 * `DIALOG_INPUT_HOLD_MS`: the overlay is there and absorbs touches, nothing on it answers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

import { setTestPlatform } from '../../../testing/platform-control.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { DialogHost, DialogQueueContext, DialogWindow } from '../DialogHost.js'
import { DIALOG_INPUT_HOLD_MS } from '../dialog-input-hold.js'
import { createDialogQueue, type DialogQueue } from '../dialog-queue.js'
import '../../../app/i18n.js'

// Every other spec runs without the hold (`src/testing/no-dialog-hold.ts`).
vi.unmock('../dialog-input-hold.js')

const focused: string[] = []
const escapes: (() => void)[] = []

vi.mock('react-native', async (importOriginal) => {
  const native = await importOriginal<typeof import('react-native')>()
  const react = await import('react')
  return {
    ...native,
    AccessibilityInfo: {
      sendAccessibilityEvent: (node: unknown, event: string): void => {
        focused.push(`${event}:${node instanceof HTMLElement ? (node.textContent ?? '') : ''}`)
      },
    },
    View: (props: React.ComponentProps<typeof native.View>) => {
      if (props.onAccessibilityEscape !== undefined) escapes.push(props.onAccessibilityEscape)
      return react.createElement(native.View, props)
    },
  }
})

const TITLE = 'Delete the thing?'
const NEXT = 'And the other one?'

beforeEach(() => {
  vi.useFakeTimers()
  setTestPlatform('ios')
  focused.length = 0
  escapes.length = 0
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function mount(queue: DialogQueue, windowOpen = false): (open: boolean) => void {
  const tree = (open: boolean): React.ReactElement =>
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(
        DialogQueueContext.Provider,
        { value: queue },
        open ? React.createElement(DialogWindow, { children: null }) : null,
        React.createElement(DialogHost, { root: true }),
      ),
    )
  const view = render(tree(windowOpen))
  return (open) => view.rerender(tree(open))
}

function ask(queue: DialogQueue, title: string, answers: string[]): void {
  act(() => {
    void queue.confirm({ title, confirmLabel: 'Yes', cancelLabel: 'No', destructive: true }).then((ok) => {
      answers.push(`${title}:${String(ok)}`)
    })
  })
}

async function press(label: string): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByText(label))
  })
}

function pass(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

describe('a question takes no answer for its first moment on screen', () => {
  it('runs with the real hold, which outlasts a double tap', () => {
    expect(DIALOG_INPUT_HOLD_MS).toBeGreaterThanOrEqual(300)
  })

  it('ignores the buttons and the backdrop at t=0, and answers once the hold is over', async () => {
    const queue = createDialogQueue()
    const answers: string[] = []
    mount(queue)
    ask(queue, TITLE, answers)

    await press('Yes')
    await press('No')
    await act(async () => {
      fireEvent.click(screen.getByLabelText('No', { selector: '[aria-label="No"]' }))
    })
    pass(DIALOG_INPUT_HOLD_MS - 1)
    await press('Yes')
    expect(answers).toEqual([])
    // Still there, so the touches landed on the dialog and not on what is under it.
    expect(screen.getByTestId('dialog-overlay')).toBeTruthy()

    pass(1)
    await press('Yes')
    expect(answers).toEqual([`${TITLE}:true`])
  })

  it('holds the second of two in a row: a double tap answers one question', async () => {
    const queue = createDialogQueue()
    const answers: string[] = []
    mount(queue)
    ask(queue, TITLE, answers)
    ask(queue, NEXT, answers)
    pass(DIALOG_INPUT_HOLD_MS)

    await press('Yes')
    await press('Yes')
    expect(answers).toEqual([`${TITLE}:true`])
    expect(screen.getByText(NEXT)).toBeTruthy()

    pass(DIALOG_INPUT_HOLD_MS)
    await press('No')
    expect(answers).toEqual([`${TITLE}:true`, `${NEXT}:false`])
  })

  it('holds again a question that moves to another host, and again when it comes back', async () => {
    const queue = createDialogQueue()
    const answers: string[] = []
    const setWindow = mount(queue)
    ask(queue, TITLE, answers)
    pass(DIALOG_INPUT_HOLD_MS)

    act(() => setWindow(true))
    await press('Yes')
    expect(answers).toEqual([])
    pass(DIALOG_INPUT_HOLD_MS)

    act(() => setWindow(false))
    await press('Yes')
    expect(answers).toEqual([])
    pass(DIALOG_INPUT_HOLD_MS)
    await press('Yes')
    expect(answers).toEqual([`${TITLE}:true`])
  })

  it('ignores the keyboard submit of a prompt during the hold', async () => {
    const queue = createDialogQueue()
    const answers: (string | null)[] = []
    mount(queue)
    act(() => {
      void queue
        .prompt({ title: TITLE, initialValue: 'note', submitLabel: 'Save', cancelLabel: 'No', multiline: false, presets: [] })
        .then((value) => {
          answers.push(value)
        })
    })
    const submit = async (): Promise<void> => {
      await act(async () => {
        fireEvent.keyDown(screen.getByLabelText(TITLE), { key: 'Enter' })
      })
    }
    await submit()
    expect(answers).toEqual([])
    pass(DIALOG_INPUT_HOLD_MS)
    await submit()
    expect(answers).toEqual(['note'])
  })
})

describe('with VoiceOver', () => {
  it('moves to the title once the question can be read and answered', () => {
    const queue = createDialogQueue()
    mount(queue)
    ask(queue, TITLE, [])
    expect(focused).toEqual([])
    pass(DIALOG_INPUT_HOLD_MS)
    expect(focused).toEqual([`focus:${TITLE}`])
  })

  it('the escape gesture cancels a question and dismisses a notice', async () => {
    const queue = createDialogQueue()
    const answers: string[] = []
    mount(queue)
    ask(queue, TITLE, answers)
    act(() => {
      queue.notice({ title: NEXT, dismissLabel: 'OK' })
    })
    const escape = async (): Promise<void> => {
      await act(async () => {
        escapes.at(-1)?.()
      })
    }
    pass(DIALOG_INPUT_HOLD_MS)
    await escape()
    expect(answers).toEqual([`${TITLE}:false`])
    pass(DIALOG_INPUT_HOLD_MS)
    await escape()
    expect(queue.getSnapshot().head).toBeUndefined()
  })
})
