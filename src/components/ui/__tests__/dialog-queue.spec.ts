/**
 * The promise semantics of the app's dialog queue (`dialog-queue.ts`) — the
 * state behind `useConfirm` / `useNotice` / `usePrompt`, with no renderer.
 *
 * Every confirmation in the app is `if (!(await confirm(...))) return`, so what
 * matters is exactly when and with what that promise settles: TRUE only from
 * the confirm button, FALSE from cancel and from every dismissal, and never
 * twice. A second request waits its turn instead of replacing the first.
 */
import { describe, expect, it, vi } from 'vitest'

import {
  FAST_PRESENT_ATTEMPTS,
  ROOT_HOST_DEPTH,
  createDialogQueue,
  type ConfirmDialogSpec,
  type DialogQueue,
  type DialogRequest,
  type PromptDialogSpec,
} from '../dialog-queue.js'

const confirmSpec = (title: string): ConfirmDialogSpec => ({
  title,
  confirmLabel: 'Confirm',
  cancelLabel: 'Cancel',
  destructive: false,
})

const promptSpec = (title: string): PromptDialogSpec => ({
  title,
  initialValue: '',
  submitLabel: 'Confirm',
  cancelLabel: 'Cancel',
  multiline: false,
  presets: [],
})

/** The id of the request on screen; throws when nothing is. */
function headId(queue: DialogQueue): number {
  const head = queue.getSnapshot().head
  if (head === undefined) throw new Error('no dialog is pending')
  return head.id
}

describe('a confirmation settles once, with the answer given', () => {
  it('resolves TRUE on confirm', async () => {
    const queue = createDialogQueue()
    const answer = queue.confirm(confirmSpec('Delete?'))
    queue.settle(headId(queue), true)
    await expect(answer).resolves.toBe(true)
    expect(queue.getSnapshot().head).toBeUndefined()
  })

  it('resolves FALSE on cancel and on dismissal — they are the same answer', async () => {
    const queue = createDialogQueue()
    const answer = queue.confirm(confirmSpec('Delete?'))
    queue.settle(headId(queue), false)
    await expect(answer).resolves.toBe(false)
  })

  it('stays pending until it is answered', async () => {
    const queue = createDialogQueue()
    let settled = false
    void queue.confirm(confirmSpec('Delete?')).then(() => {
      settled = true
    })
    await Promise.resolve()
    expect(settled).toBe(false)
    expect(queue.getSnapshot().head?.title).toBe('Delete?')
  })

  it('ignores a second press on a dialog that was already answered', async () => {
    const queue = createDialogQueue()
    const first = queue.confirm(confirmSpec('First?'))
    const second = queue.confirm(confirmSpec('Second?'))
    const firstId = headId(queue)
    queue.settle(firstId, false)
    // The button of the FIRST dialog, pressed again before it left the screen:
    // it must not answer the second question.
    queue.settle(firstId, true)
    await expect(first).resolves.toBe(false)
    expect(queue.getSnapshot().head?.title).toBe('Second?')
    queue.settle(headId(queue), true)
    await expect(second).resolves.toBe(true)
  })
})

describe('two requests are queued, not replaced', () => {
  it('asks them in order and answers each on its own', async () => {
    const queue = createDialogQueue()
    const first = queue.confirm(confirmSpec('First?'))
    const second = queue.confirm(confirmSpec('Second?'))

    expect(queue.getSnapshot().head?.title).toBe('First?')
    queue.settle(headId(queue), true)
    expect(queue.getSnapshot().head?.title).toBe('Second?')
    queue.settle(headId(queue), false)

    await expect(first).resolves.toBe(true)
    await expect(second).resolves.toBe(false)
    expect(queue.getSnapshot().head).toBeUndefined()
  })

  it('keeps a notice raised by a confirmation behind it, then shows it', () => {
    const queue = createDialogQueue()
    void queue.confirm(confirmSpec('Delete?'))
    queue.notice({ title: 'Deleted', dismissLabel: 'OK' })
    expect(queue.getSnapshot().head?.kind).toBe('confirm')
    queue.settle(headId(queue), true)
    expect(queue.getSnapshot().head?.title).toBe('Deleted')
    queue.settle(headId(queue), true)
    expect(queue.getSnapshot().head).toBeUndefined()
  })
})

describe('a prompt answers with the text, or null', () => {
  it('resolves the typed text on submit — an empty string is an answer', async () => {
    const queue = createDialogQueue()
    const typed = queue.prompt(promptSpec('Note'))
    queue.settle(headId(queue), true, 'left open')
    await expect(typed).resolves.toBe('left open')

    const blank = queue.prompt(promptSpec('Note'))
    queue.settle(headId(queue), true, '')
    await expect(blank).resolves.toBe('')
  })

  it('resolves NULL on cancel, whatever was typed', async () => {
    const queue = createDialogQueue()
    const answer = queue.prompt(promptSpec('Note'))
    queue.settle(headId(queue), false, 'half a sentence')
    await expect(answer).resolves.toBeNull()
  })
})

describe('the top-most host draws the dialog', () => {
  it('is the window over the root, and falls back when that one goes away', () => {
    const queue = createDialogQueue()
    expect(queue.getSnapshot().topHost).toBeNull()
    queue.registerHost('root', ROOT_HOST_DEPTH)
    const closeSheet = queue.registerHost('sheet', 1)
    expect(queue.getSnapshot().topHost).toBe('sheet')

    // The sheet closes with a question still pending: the question is not
    // lost, the root host takes it.
    void queue.confirm(confirmSpec('Delete?'))
    closeSheet()
    const snapshot = queue.getSnapshot()
    expect(snapshot.topHost).toBe('root')
    expect(snapshot.head?.title).toBe('Delete?')
  })

  it('keeps the root host at the bottom even when it registers LAST', () => {
    // Effects run children-first: a sheet already open when the provider
    // mounts registers before the root host does.
    const queue = createDialogQueue()
    const closeSheet = queue.registerHost('sheet', 1)
    queue.registerHost('root', ROOT_HOST_DEPTH)
    expect(queue.getSnapshot().topHost).toBe('sheet')
    closeSheet()
    expect(queue.getSnapshot().topHost).toBe('root')
  })

  it('ranks a window inside a window above it, whichever registers first', () => {
    // Same commit, children-first: the inner window registers BEFORE the
    // sheet that contains it.
    const queue = createDialogQueue()
    queue.registerHost('root', ROOT_HOST_DEPTH)
    const closeInner = queue.registerHost('inner', 2)
    queue.registerHost('sheet', 1)
    expect(queue.getSnapshot().topHost).toBe('inner')
    closeInner()
    expect(queue.getSnapshot().topHost).toBe('sheet')
  })

  it('prefers the later of two windows at the same depth', () => {
    const queue = createDialogQueue()
    queue.registerHost('first', 1)
    queue.registerHost('second', 1)
    expect(queue.getSnapshot().topHost).toBe('second')
  })

  it('tells subscribers about every change, and stops when unsubscribed', () => {
    const queue = createDialogQueue()
    let calls = 0
    const unsubscribe = queue.subscribe(() => {
      calls += 1
    })
    queue.registerHost('root', ROOT_HOST_DEPTH)
    void queue.confirm(confirmSpec('Delete?'))
    queue.settle(headId(queue), true)
    expect(calls).toBe(3)
    unsubscribe()
    queue.notice({ title: 'Done', dismissLabel: 'OK' })
    expect(calls).toBe(3)
  })
})

describe('a presentation that was never reported shown is asked again', () => {
  it('counts an attempt per retry, until the host reports the dialog shown', () => {
    const queue = createDialogQueue()
    queue.registerHost('root', ROOT_HOST_DEPTH)
    void queue.confirm(confirmSpec('Delete?'))
    const id = headId(queue)
    expect(queue.getSnapshot().attempt).toBe(0)

    queue.retryPresentation(id)
    expect(queue.getSnapshot().attempt).toBe(1)

    queue.markShown(id)
    queue.retryPresentation(id)
    expect(queue.getSnapshot().attempt).toBe(1)
  })

  it('never gives up: after the fast retries it goes on at the slow cadence', () => {
    const onSlowRetry = vi.fn<(head: DialogRequest) => void>()
    const queue = createDialogQueue({ onSlowRetry })
    queue.registerHost('root', ROOT_HOST_DEPTH)
    void queue.confirm(confirmSpec('Delete?'))
    const id = headId(queue)

    for (let i = 0; i < FAST_PRESENT_ATTEMPTS - 1; i += 1) queue.retryPresentation(id)
    expect(queue.getSnapshot().cadence).toBe('fast')
    expect(onSlowRetry).not.toHaveBeenCalled()

    queue.retryPresentation(id)
    expect(queue.getSnapshot().cadence).toBe('slow')
    expect(onSlowRetry).toHaveBeenCalledTimes(1)
    expect(onSlowRetry.mock.calls[0]?.[0].id).toBe(id)

    // Every further retry is still a fresh presentation, and the switch is
    // reported once, not per retry.
    for (let i = 0; i < 20; i += 1) queue.retryPresentation(id)
    expect(queue.getSnapshot().attempt).toBe(FAST_PRESENT_ATTEMPTS + 20)
    expect(queue.getSnapshot().cadence).toBe('slow')
    expect(onSlowRetry).toHaveBeenCalledTimes(1)

    // Shown at last: nothing more is asked.
    queue.markShown(id)
    queue.retryPresentation(id)
    expect(queue.getSnapshot().attempt).toBe(FAST_PRESENT_ATTEMPTS + 20)
  })

  it('presents again at once when the window that blocked it closes, with fast retries anew', () => {
    const onSlowRetry = vi.fn<(head: DialogRequest) => void>()
    const queue = createDialogQueue({ onSlowRetry })
    queue.registerHost('root', ROOT_HOST_DEPTH)
    void queue.confirm(confirmSpec('Delete?'))
    const id = headId(queue)
    for (let i = 0; i < FAST_PRESENT_ATTEMPTS; i += 1) queue.retryPresentation(id)
    expect(queue.getSnapshot().cadence).toBe('slow')

    let calls = 0
    queue.subscribe(() => {
      calls += 1
    })
    queue.presentationUnblocked()
    expect(calls).toBe(1)
    expect(queue.getSnapshot().attempt).toBe(FAST_PRESENT_ATTEMPTS + 1)
    expect(queue.getSnapshot().cadence).toBe('fast')

    // The menu is still animating out and this one is refused too: a whole
    // new run of fast retries, and a second switch is a second report.
    for (let i = 0; i < FAST_PRESENT_ATTEMPTS; i += 1) queue.retryPresentation(id)
    expect(queue.getSnapshot().cadence).toBe('slow')
    expect(onSlowRetry).toHaveBeenCalledTimes(2)
  })

  it('leaves a shown dialog, and an empty queue, alone when a window closes', () => {
    const queue = createDialogQueue()
    queue.registerHost('root', ROOT_HOST_DEPTH)
    let calls = 0
    queue.subscribe(() => {
      calls += 1
    })
    queue.presentationUnblocked()
    expect(calls).toBe(0)

    void queue.confirm(confirmSpec('Delete?'))
    queue.markShown(headId(queue))
    queue.presentationUnblocked()
    expect(calls).toBe(1)
    expect(queue.getSnapshot().attempt).toBe(0)
  })

  it('a later question behind a slow head starts fast once the head is answered', () => {
    const queue = createDialogQueue()
    queue.registerHost('root', ROOT_HOST_DEPTH)
    void queue.confirm(confirmSpec('First?'))
    queue.notice({ title: 'Second', dismissLabel: 'OK' })
    const first = headId(queue)
    for (let i = 0; i < FAST_PRESENT_ATTEMPTS + 2; i += 1) queue.retryPresentation(first)
    queue.settle(first, false)
    const snapshot = queue.getSnapshot()
    expect(snapshot.head?.title).toBe('Second')
    expect(snapshot.attempt).toBe(0)
    expect(snapshot.cadence).toBe('fast')
  })

  it('starts over for the next question and for a new host', () => {
    const queue = createDialogQueue()
    queue.registerHost('root', ROOT_HOST_DEPTH)
    void queue.confirm(confirmSpec('First?'))
    void queue.confirm(confirmSpec('Second?'))
    const first = headId(queue)
    queue.markShown(first)
    queue.settle(first, true)

    // "Shown" belonged to the first question: the second can be retried.
    const second = headId(queue)
    queue.retryPresentation(second)
    expect(queue.getSnapshot().attempt).toBe(1)

    // …and to the host that showed it: a sheet opening takes the question
    // over as a presentation of its own.
    queue.markShown(second)
    queue.registerHost('sheet', 1)
    expect(queue.getSnapshot().attempt).toBe(0)
    queue.retryPresentation(second)
    expect(queue.getSnapshot().attempt).toBe(1)
  })

  it('ignores a retry or a report for anything but the head', () => {
    const queue = createDialogQueue()
    queue.registerHost('root', ROOT_HOST_DEPTH)
    void queue.confirm(confirmSpec('First?'))
    const first = headId(queue)
    queue.retryPresentation(first + 1)
    queue.markShown(first + 1)
    expect(queue.getSnapshot().attempt).toBe(0)
    queue.retryPresentation(first)
    expect(queue.getSnapshot().attempt).toBe(1)
  })
})

describe('a question whose reason has gone', () => {
  it('is withdrawn as a cancel, on screen or still waiting, and the next one takes its place', async () => {
    const queue = createDialogQueue()
    const first = new AbortController()
    const second = new AbortController()
    const answers = [queue.confirm(confirmSpec('A'), first.signal), queue.confirm(confirmSpec('B'), second.signal), queue.confirm(confirmSpec('C'))]
    second.abort()
    await expect(answers[1]).resolves.toBe(false)
    expect(queue.getSnapshot().head?.title).toBe('A')
    first.abort()
    await expect(answers[0]).resolves.toBe(false)
    expect(queue.getSnapshot().head?.title).toBe('C')
  })

  it('is never asked when it had gone already', async () => {
    const queue = createDialogQueue()
    const gone = new AbortController()
    gone.abort()
    await expect(queue.confirm(confirmSpec('A'), gone.signal)).resolves.toBe(false)
    expect(queue.getSnapshot().head).toBeUndefined()
  })
})
