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
 *   modal window (`SheetModal` mounts one). The TOP-MOST host draws the head:
 *   the DEEPEST window, the latest of two equally deep ones, the root only
 *   when there is no window. Depth is the nesting of windows in the tree, not
 *   the order hosts registered in — effects run children-first, so a window
 *   mounted in the same commit as its parent registers BEFORE it.
 *   On iOS this is a correctness rule, not styling: a view controller that is
 *   already presenting a modal refuses a second presentation, so a dialog
 *   drawn by the root host while a sheet is open never appears.
 * - A presentation can still be refused: a menu that closes in the same tick
 *   it raises a dialog is a modal being dismissed while the dialog's is being
 *   presented. So the head is not assumed shown: the host reports it
 *   (`markShown`), and until it does `retryPresentation` asks for a fresh
 *   presentation (`attempt`). A head that was never drawn must not sit at the
 *   front of the queue for ever — every later dialog would wait behind it.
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
  /** The host that draws `head`: the deepest one, the latest of equals.
   *  `null` with none. */
  readonly topHost: string | null
  /** How many times the presentation of `head` by `topHost` was asked again
   *  because it was not reported shown. Back to 0 with a new head or host. */
  readonly attempt: number
}

/** The app-root host: below every window, whenever it registers. */
export const ROOT_HOST_DEPTH = 0

/** A presentation not reported shown is asked again this many times at most:
 *  a platform that never reports must not remount the dialog for ever. */
export const MAX_PRESENT_ATTEMPTS = 5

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
  /** Add a host at `depth` (`ROOT_HOST_DEPTH` for the app root, 1 for a window
   *  on it, 2 for a window inside that one …); the returned function removes it. */
  readonly registerHost: (hostId: string, depth: number) => Unsubscribe
  /** The host presented `id`. A no-op unless `id` is the head. */
  readonly markShown: (id: number) => void
  /** Ask for the head to be presented again — only when `id` is the head, it
   *  was not reported shown, and attempts remain. */
  readonly retryPresentation: (id: number) => void
  readonly subscribe: (listener: DialogQueueListener) => Unsubscribe
  readonly getSnapshot: () => DialogQueueSnapshot
}

const EMPTY: DialogQueueSnapshot = { head: undefined, topHost: null, attempt: 0 }

interface RegisteredHost {
  readonly id: string
  readonly depth: number
}

/** The deepest host; among equals, the one registered last. */
function topOf(hosts: readonly RegisteredHost[]): string | null {
  let top: RegisteredHost | null = null
  for (const host of hosts) {
    if (top === null || host.depth >= top.depth) top = host
  }
  return top === null ? null : top.id
}

export function createDialogQueue(): DialogQueue {
  let queue: readonly DialogRequest[] = []
  let hosts: readonly RegisteredHost[] = []
  let shown = false
  let nextId = 1
  let snapshot: DialogQueueSnapshot = EMPTY
  let listeners: readonly DialogQueueListener[] = []

  const publish = (): void => {
    const head = queue[0]
    const topHost = topOf(hosts)
    // A new question, or the same one handed to another host, is a new
    // presentation: nothing was shown yet and no attempt was spent.
    const same = head?.id === snapshot.head?.id && topHost === snapshot.topHost
    if (!same) shown = false
    snapshot = { head, topHost, attempt: same ? snapshot.attempt : 0 }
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
    registerHost: (hostId, depth) => {
      hosts = [...hosts.filter((host) => host.id !== hostId), { id: hostId, depth }]
      publish()
      return () => {
        hosts = hosts.filter((host) => host.id !== hostId)
        publish()
      }
    },
    markShown: (id) => {
      if (queue[0]?.id === id) shown = true
    },
    retryPresentation: (id) => {
      if (queue[0]?.id !== id || shown || snapshot.attempt >= MAX_PRESENT_ATTEMPTS) return
      snapshot = { ...snapshot, attempt: snapshot.attempt + 1 }
      for (const listener of listeners) listener()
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
