/**
 * The app's dialog queue — the state behind `useConfirm` / `useNotice` /
 * `usePrompt`, with no React in it.
 *
 * ONE queue for the whole app, and a stack of HOSTS that can draw its head.
 * The two are separate on purpose:
 *
 * - A request is never tied to the component that raised it. A screen takes
 *   `confirm` from its hook and a button inside one of its sheets calls it; the
 *   dialog must open over that sheet, not under it.
 * - A host is a place a dialog can be presented from: the app root, and every
 *   modal window (`SheetModal` mounts one). The TOP-MOST host — the last one
 *   mounted — draws the head. On iOS that is a correctness rule, not styling: a
 *   view controller that is already presenting a modal refuses a second
 *   presentation, so a dialog drawn by the root host while a sheet is open never
 *   appears and the promise the caller awaits never settles.
 *
 * Requests are QUEUED, never replaced: the common sequence is a confirmation
 * whose success handler raises a notice, and both can be in flight within one
 * tick. When a host goes away (its sheet closed) the head simply passes to the
 * next host down — the question is still asked.
 */

/** One preset checkbox of a prompt. `phrase` is what lands in the text. */
export interface DialogPromptPreset {
  readonly id: string
  readonly phrase: string
}

export interface ConfirmDialogSpec {
  readonly title: string
  readonly message?: string
  readonly confirmLabel: string
  readonly cancelLabel: string
  readonly destructive: boolean
}

export interface NoticeDialogSpec {
  readonly title: string
  readonly message?: string
  readonly dismissLabel: string
}

export interface PromptDialogSpec {
  readonly title: string
  readonly message?: string
  readonly placeholder?: string
  readonly initialValue: string
  readonly submitLabel: string
  readonly cancelLabel: string
  readonly multiline: boolean
  readonly presets: readonly DialogPromptPreset[]
}

export interface ConfirmDialogRequest extends ConfirmDialogSpec {
  readonly kind: 'confirm'
  readonly id: number
  readonly resolve: (value: boolean) => void
}

export interface NoticeDialogRequest extends NoticeDialogSpec {
  readonly kind: 'notice'
  readonly id: number
}

export interface PromptDialogRequest extends PromptDialogSpec {
  readonly kind: 'prompt'
  readonly id: number
  readonly resolve: (value: string | null) => void
}

export type DialogRequest = ConfirmDialogRequest | NoticeDialogRequest | PromptDialogRequest

export interface DialogQueueSnapshot {
  /** The request being asked now, or `undefined` when nothing is pending. */
  readonly head: DialogRequest | undefined
  /** The host that draws `head`: the last one mounted. `null` with none. */
  readonly topHost: string | null
}

export type DialogQueueListener = () => void
export type Unsubscribe = () => void

export interface DialogQueue {
  readonly confirm: (spec: ConfirmDialogSpec) => Promise<boolean>
  readonly notice: (spec: NoticeDialogSpec) => void
  readonly prompt: (spec: PromptDialogSpec) => Promise<string | null>
  /**
   * Answer the head. `accepted: false` is the cancel button, the backdrop and
   * the system back key alike. A no-op unless `id` IS the head, so a second
   * press on a button that is still on screen cannot answer the next question.
   */
  readonly settle: (id: number, accepted: boolean, text?: string) => void
  /** Put a host on top of the stack; the returned function removes it. */
  readonly registerHost: (hostId: string) => Unsubscribe
  readonly subscribe: (listener: DialogQueueListener) => Unsubscribe
  readonly getSnapshot: () => DialogQueueSnapshot
}

const EMPTY: DialogQueueSnapshot = { head: undefined, topHost: null }

export function createDialogQueue(): DialogQueue {
  let queue: readonly DialogRequest[] = []
  let hosts: readonly string[] = []
  let nextId = 1
  let snapshot: DialogQueueSnapshot = EMPTY
  let listeners: readonly DialogQueueListener[] = []

  const publish = (): void => {
    snapshot = { head: queue[0], topHost: hosts[hosts.length - 1] ?? null }
    for (const listener of listeners) listener()
  }

  const takeId = (): number => {
    const id = nextId
    nextId += 1
    return id
  }

  const push = (request: DialogRequest): void => {
    queue = [...queue, request]
    publish()
  }

  return {
    confirm: (spec) =>
      new Promise<boolean>((resolve) => {
        push({ ...spec, kind: 'confirm', id: takeId(), resolve })
      }),
    notice: (spec) => {
      push({ ...spec, kind: 'notice', id: takeId() })
    },
    prompt: (spec) =>
      new Promise<string | null>((resolve) => {
        push({ ...spec, kind: 'prompt', id: takeId(), resolve })
      }),
    settle: (id, accepted, text) => {
      const head = queue[0]
      if (head === undefined || head.id !== id) return
      queue = queue.slice(1)
      publish()
      if (head.kind === 'confirm') head.resolve(accepted)
      if (head.kind === 'prompt') head.resolve(accepted ? (text ?? '') : null)
    },
    registerHost: (hostId) => {
      hosts = [...hosts.filter((id) => id !== hostId), hostId]
      publish()
      return () => {
        hosts = hosts.filter((id) => id !== hostId)
        publish()
      }
    },
    subscribe: (listener) => {
      listeners = [...listeners, listener]
      return () => {
        listeners = listeners.filter((entry) => entry !== listener)
      }
    },
    getSnapshot: () => snapshot,
  }
}
