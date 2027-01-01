/**
 * The app's confirmation / notice / prompt surface — one call shape, one
 * themed dialog, on iOS, Android and the web.
 *
 * ## Why this exists
 *
 * `Alert.alert` is `static alert() {}` in react-native-web 0.21: an empty
 * function body. Every confirmation in this app was therefore MUTE on the
 * browser and the PWA — no dialog opened, and the `onPress` that performs the
 * write was never called. The operator found it because assigning faces to a
 * group from a browser did nothing whatsoever. The web got an in-app dialog
 * first; the phone kept the system alert until the operator asked for the same
 * themed dialog everywhere. Nothing in the app calls the system alert now, and
 * `__tests__/no-system-alert.spec.ts` keeps it that way.
 *
 * ## The contract
 *
 * Deliberately the same one `@dominevo/ui-library` exposes to the admin UI
 * (`composites/confirm-dialog.tsx`): promise-based, `Promise<boolean>`, options
 * by name. That library's PROVIDER is unusable here — it renders raw `<div>` /
 * `<button>` with Tailwind classes, which have no meaning under React Native —
 * so the contract is reused and the rendering is not.
 *
 * A call site reads the same everywhere, and the gate is structural: the write
 * lives BELOW an early return, so a refused confirmation cannot reach it.
 *
 * ```ts
 * const confirm = useConfirm()
 * if (!(await confirm({ title, message, destructive: true }))) return
 * doTheWrite()
 * ```
 *
 * ## Where it is drawn
 *
 * The hooks only ENQUEUE (`dialog-queue.ts`); `DialogHost` draws. The provider
 * mounts the root host, `SheetModal` mounts one in its own window, and the
 * top-most host shows the dialog — so a question asked from inside a sheet
 * opens over that sheet, whichever component the `confirm` function came from.
 * On iOS the host draws it as a view of its window, not as a native modal, and
 * takes no answer for its first moment (`DialogHost`).
 *
 * Requests are QUEUED, not replaced: the common sequence is a confirm whose
 * success handler raises a notice, and both can be in flight within the same
 * tick. Dropping one would put back exactly the silence this removes.
 */
import React, { useCallback, useContext, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { log } from '../../lib/logger.js'
import { openModalNames } from '../../lib/open-modals.js'
import { DialogHost, DialogQueueContext } from './DialogHost.js'
import {
  createDialogQueue,
  type DialogPromptPreset,
  type DialogQueue,
  type DialogRequest,
} from './dialog-queue.js'

export interface ConfirmOptions {
  readonly title: string
  readonly message?: string
  /** Defaults to `v2.common.confirm`. */
  readonly confirmLabel?: string
  /** Defaults to `v2.common.cancel`. */
  readonly cancelLabel?: string
  /** The danger fill on the confirm button. Deletions and resets. */
  readonly destructive?: boolean
  /** Withdraws the question, as a cancel, when what it is about has left the screen. */
  readonly signal?: AbortSignal
  /** The question reached the screen. May be told more than once. */
  readonly onShown?: () => void
}

export interface NoticeOptions {
  readonly title: string
  readonly message?: string
  /** Defaults to `v2.common.ok`. */
  readonly dismissLabel?: string
}

export interface PromptOptions {
  readonly title: string
  readonly message?: string
  readonly placeholder?: string
  /** Pre-fills the field — an operator editing an existing note sees it. */
  readonly initialValue?: string
  /** Defaults to `v2.common.confirm`. */
  readonly submitLabel?: string
  /** Defaults to `v2.common.cancel`. */
  readonly cancelLabel?: string
  /** Renders a taller, multi-line field. */
  readonly multiline?: boolean
  /**
   * Canned phrases offered as checkboxes above the field. Ticking one INSERTS
   * it into the text (see `prompt-presets.ts`) — the answer is still one
   * string, so a call site that ignores presets is unaffected and nothing new
   * travels to the server.
   */
  readonly presets?: readonly PromptPreset[]
}

/** One preset checkbox. `phrase` is what lands in the text — already
 *  translated by the caller, because the caller owns the copy. */
export type PromptPreset = DialogPromptPreset

export type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>
/** Resolves the typed text, or `null` when the operator cancelled. An empty
 *  string is a real answer ("I deliberately left it blank") and is NOT null. */
export type PromptFn = (options: PromptOptions) => Promise<string | null>
/** Fire-and-forget: a notice has nothing to answer. */
export type NoticeFn = (options: NoticeOptions) => void

/**
 * Throws without a provider, on purpose. A silent fallback would recreate the
 * defect this module exists to remove: with no host mounted the question is
 * never drawn, the promise never settles and the write never runs.
 */
function useDialogQueue(hook: string): DialogQueue {
  const queue = useContext(DialogQueueContext)
  if (queue === null) throw new Error(`${hook} must be used inside a ConfirmProvider`)
  return queue
}

export function useConfirm(): ConfirmFn {
  const queue = useDialogQueue('useConfirm')
  const { t } = useTranslation()
  return useCallback<ConfirmFn>(
    (options) =>
      queue.confirm({
        title: options.title,
        message: options.message,
        confirmLabel: options.confirmLabel ?? t('v2.common.confirm'),
        cancelLabel: options.cancelLabel ?? t('v2.common.cancel'),
        destructive: options.destructive ?? false,
        onShown: options.onShown,
      }, options.signal),
    [queue, t],
  )
}

export function useNotice(): NoticeFn {
  const queue = useDialogQueue('useNotice')
  const { t } = useTranslation()
  return useCallback<NoticeFn>(
    (options) => {
      queue.notice({
        title: options.title,
        message: options.message,
        dismissLabel: options.dismissLabel ?? t('v2.common.ok'),
      })
    },
    [queue, t],
  )
}

export function usePrompt(): PromptFn {
  const queue = useDialogQueue('usePrompt')
  const { t } = useTranslation()
  return useCallback<PromptFn>(
    (options) =>
      queue.prompt({
        title: options.title,
        message: options.message,
        placeholder: options.placeholder,
        initialValue: options.initialValue ?? '',
        submitLabel: options.submitLabel ?? t('v2.common.confirm'),
        cancelLabel: options.cancelLabel ?? t('v2.common.cancel'),
        multiline: options.multiline ?? false,
        presets: options.presets ?? [],
      }),
    [queue, t],
  )
}

export interface ConfirmProviderProps {
  readonly children: React.ReactNode
}

/** The app's queue. Its one log line: a dialog the platform kept refusing. */
function createAppDialogQueue(): DialogQueue {
  return createDialogQueue({
    onSlowRetry: (head: DialogRequest, depth: number): void => {
      log.warn('dialog', 'dialog not reported shown after the fast retries; retrying slowly', {
        kind: head.kind,
        id: head.id,
        depth,
        windows: openModalNames(),
      })
    },
  })
}

/** Mounted ONCE, at the app root: owns the queue, makes the hooks available
 *  and hosts the dialog for everything not inside a modal window of its own.
 *  A second provider further down would be a second queue — do not nest it. */
export function ConfirmProvider({ children }: ConfirmProviderProps): React.ReactElement {
  const [queue] = useState<DialogQueue>(createAppDialogQueue)
  return (
    <DialogQueueContext.Provider value={queue}>
      {children}
      <DialogHost root />
    </DialogQueueContext.Provider>
  )
}
