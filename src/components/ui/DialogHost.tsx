/**
 * DialogHost — draws the head of the app's dialog queue (`dialog-queue.ts`).
 *
 * The themed confirmation / notice / prompt card, on EVERY platform: iOS,
 * Android and the web. Nothing here hands off to the system alert.
 *
 * A host is mounted at the app root (`ConfirmProvider`) and inside every modal
 * window (`DialogWindow`: `SheetModal` wraps its content in one, and so does a
 * raw `<Modal>` with content). Only the TOP-MOST host renders — see `dialog-queue.ts` for why that is
 * a correctness rule and not a matter of stacking order. The queue comes
 * from context, so a host in a modal window serves the provider above it.
 *
 * ON iOS IT IS A VIEW OF THE HOST'S OWN WINDOW, never a native modal
 * (planning#1777). Presenting a view controller can be refused or lost by UIKit,
 * and what is left takes every touch with nothing to see: an empty modal host,
 * or a presented controller with no content, when a dialog was presented from a
 * window that was itself still being presented. A view that is not on screen
 * takes no touches, so a dialog drawn in the tree cannot do either.
 *
 * A view appears at once, under a finger that may be aimed at something else, so
 * on iOS a question takes no answer for its first `DIALOG_INPUT_HOLD_MS`: the
 * overlay is there and absorbs touches, the buttons, the backdrop, the keyboard's
 * submit and the VoiceOver escape do nothing.
 *
 * Android and the web keep `Modal`: a window above the host's own there, and
 * react-native-web portals it to the document.
 */
import { log } from '../../lib/logger.js'
import { openModalNames, useOpenModalName } from '../../lib/open-modals.js'
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  AccessibilityInfo,
  InputAccessoryView,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import Animated from 'react-native-reanimated'
import { useTranslation } from 'react-i18next'

import { appearTransitions, useReducedMotion } from '../../theme/motion.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING } from '../../theme/tokens.js'
import { remainingDismissMs } from '../../activity/present-after-dismiss.js'
import { ROOT_HOST_DEPTH, type DialogQueue, type DialogRequest } from './dialog-queue.js'
import { KeyboardInsetView } from './KeyboardInset.js'
import { MODAL_ORIENTATIONS } from './modal-orientations.js'
import { presetSelected, togglePreset } from './prompt-presets.js'
import { AppModal } from './AppModal.js'

/** Ties the multiline field to its UIKit keyboard bar (iOS only). */
const KEYBOARD_ACCESSORY_ID = 'dominevo-prompt-keyboard'

/**
 * How long a question drawn in the tree (iOS) ignores every answer, counted from
 * the moment it is on screen: per question, and again when it moves to another
 * host. Longer than a double tap, so a second tap of the gesture that raised or
 * answered the previous question never answers this one.
 */
export const DIALOG_INPUT_HOLD_MS = 350

/** The queue `ConfirmProvider` serves; `null` outside one. */
export const DialogQueueContext = createContext<DialogQueue | null>(null)

/** How many modal windows deep the current subtree is; 0 on the app root. */
const DialogDepthContext = createContext<number>(ROOT_HOST_DEPTH)

/**
 * How long a presentation may go unreported before it is asked again. Longer
 * than a modal's dismissal animation: the case this exists for is a menu
 * closing in the tick that raised the dialog.
 */
export const PRESENT_RETRY_MS = 700

/**
 * The same wait once the fast retries are spent (`FAST_PRESENT_ATTEMPTS`):
 * whatever refuses the presentation is staying (a menu left open), so the
 * dialog is asked for at this pace until it is shown or answered.
 */
export const PRESENT_SLOW_RETRY_MS = 2000

/**
 * For a modal window that hosts no dialog and closes with its choice (a menu):
 * while it is open the platform can refuse the dialog's presentation, so its
 * closing is the moment to ask again rather than the next retry tick.
 * Only Android presents a dialog; elsewhere it is a no-op.
 */
export function useDialogBlocker(open: boolean): void {
  const queue = useContext(DialogQueueContext)
  useEffect(() => {
    if (!open || queue === null || Platform.OS !== 'android') return undefined
    return () => {
      queue.presentationUnblocked()
    }
  }, [open, queue])
}

export interface DialogHostProps {
  /** Only `ConfirmProvider` sets it: the app-root host, below every window. */
  readonly root?: boolean
}

/**
 * The dialog, hosted in the window it is rendered in. Renders nothing outside
 * a `ConfirmProvider`: with no queue there is nothing to draw and nobody who
 * could have asked (the hooks throw there).
 */
export function DialogHost({ root = false }: DialogHostProps): React.ReactElement | null {
  const queue = useContext(DialogQueueContext)
  const windowDepth = useContext(DialogDepthContext)
  if (queue === null) return null
  return <QueueDialog queue={queue} depth={root ? ROOT_HOST_DEPTH : windowDepth + 1} />
}

export interface DialogWindowProps {
  readonly children: React.ReactNode
}

/**
 * The content of a modal window — `SheetModal`'s, and a raw `<Modal>`'s:
 * hosts the dialog here AND tells the windows inside that they are one level
 * deeper, so theirs outrank this one whatever order they mount in. A window
 * never mounts a bare `<DialogHost />`: its content would stay at the depth of
 * the window below, and a sheet opened from it would tie with this host.
 */
export function DialogWindow({ children }: DialogWindowProps): React.ReactElement {
  const windowDepth = useContext(DialogDepthContext)
  return (
    <>
      <DialogDepthContext.Provider value={windowDepth + 1}>{children}</DialogDepthContext.Provider>
      <DialogHost />
    </>
  )
}

interface QueueDialogProps {
  readonly queue: DialogQueue
  readonly depth: number
}

function QueueDialog({ queue, depth }: QueueDialogProps): React.ReactElement | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const hostId = useId()
  useEffect(() => queue.registerHost(hostId, depth), [queue, hostId, depth])
  const snapshot = useSyncExternalStore(queue.subscribe, queue.getSnapshot)
  const head: DialogRequest | undefined = snapshot.topHost === hostId ? snapshot.head : undefined

  const [draft, setDraft] = useState<string>('')
  // Whether the software keyboard is up. Drives the backdrop's two meanings
  // and the "Done" affordance over a multiline field, which has no return key
  // of its own to close with.
  const [keyboardUp, setKeyboardUp] = useState<boolean>(false)
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => {
      setKeyboardUp(true)
    })
    const hidden = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardUp(false)
    })
    return () => {
      shown.remove()
      hidden.remove()
    }
  }, [])

  // Seed the field when a prompt reaches the head of the queue — including the
  // second of two queued prompts, which would otherwise inherit the first's text.
  const headId = head === undefined ? null : head.id
  const seededFor = useRef<number | null>(null)
  if (headId !== seededFor.current) {
    seededFor.current = headId
    if (head !== undefined && head.kind === 'prompt') setDraft(head.initialValue)
  }

  // When this host last closed a dialog; null until it has (a first dialog has
  // no dismissal to wait out, so it mounts at once).
  const [closedAt, setClosedAt] = useState<number | null>(null)
  const settle = useCallback(
    (request: DialogRequest, accepted: boolean, text?: string): void => {
      setClosedAt(Date.now())
      queue.settle(request.id, accepted, text)
    },
    [queue],
  )

  // A dialog that opens while the previous one is still animating out is
  // presented onto a controller that is being dismissed: on iOS the dismissal
  // is lost and a transparent controller stays on top, swallowing every touch
  // (planning#1337 — a delete confirm whose fast write raised its notice
  // within the fade). So a head waits out what is left of the last dialog's
  // dismissal before its Modal mounts. Android only: the web refuses nothing
  // and iOS presents nothing.
  const [releasedId, setReleasedId] = useState<number | null>(null)
  useEffect(() => {
    if (headId === null || closedAt === null || Platform.OS !== 'android') return undefined
    const timer = setTimeout(() => {
      setReleasedId(headId)
    }, remainingDismissMs(closedAt, Date.now()))
    return () => {
      clearTimeout(timer)
    }
  }, [headId, closedAt])

  // A presentation the platform refused (iOS: another modal was still being
  // dismissed) leaves a dialog nobody can answer at the head of the queue.
  // Until this Modal reports itself shown, ask for a fresh one — quickly at
  // first, then slowly, for as long as the question is pending here (the
  // queue ignores the request once the dialog was reported shown). The timer
  // goes with the answer, with the host and with this component. Android only:
  // the web refuses nothing and iOS presents nothing.
  const attempt = snapshot.attempt
  const retryMs = snapshot.cadence === 'slow' ? PRESENT_SLOW_RETRY_MS : PRESENT_RETRY_MS
  useEffect(() => {
    if (headId === null || Platform.OS !== 'android') return undefined
    const timer = setTimeout(() => {
      queue.retryPresentation(headId)
    }, retryMs)
    return () => {
      clearTimeout(timer)
    }
  }, [queue, headId, attempt, retryMs])

  const held = Platform.OS === 'android' && closedAt !== null && releasedId !== head?.id
  const drawn = head !== undefined && !held
  useOpenModalName('dialog', drawn)

  // One line per question and host: where it was drawn, over what, and after how many refused presentations.
  const logged = useRef<number | null>(null)
  const shown = useCallback(
    (request: DialogRequest): void => {
      queue.markShown(request.id)
      if (logged.current === request.id) return
      logged.current = request.id
      const detail = {
        kind: request.kind,
        id: request.id,
        depth,
        retries: queue.getSnapshot().attempt,
        windows: openModalNames().filter((name) => name !== 'dialog'),
      }
      if (detail.retries > 0) log.warn('dialog', 'dialog shown after retries', detail)
      else log.info('dialog', 'dialog shown', detail)
    },
    [queue, depth],
  )

  // Drawn in the tree there is no presentation to wait for: on screen with this commit. A keyboard left up by the field
  // underneath goes, as it did when a native window took over; a prompt moves it to its own field instead.
  const inTree = Platform.OS === 'ios'
  useEffect(() => {
    if (!inTree || !drawn) return
    if (head.kind !== 'prompt') Keyboard.dismiss()
    shown(head)
  }, [inTree, drawn, head, shown])

  // The hold (see the header). The cleanup disarms, so a question that leaves
  // this host and comes back is held again. VoiceOver is moved to the title only
  // once the fade is over: it does not land on a view that is still transparent.
  const reducedMotion = useReducedMotion()
  const titleRef = useRef<React.ComponentRef<typeof Text>>(null)
  const [armedId, setArmedId] = useState<number | null>(null)
  useEffect(() => {
    if (!inTree || !drawn) return undefined
    const timer = setTimeout(() => {
      setArmedId(headId)
      if (titleRef.current !== null) AccessibilityInfo.sendAccessibilityEvent(titleRef.current, 'focus')
    }, DIALOG_INPUT_HOLD_MS)
    return () => {
      clearTimeout(timer)
      setArmedId(null)
    }
  }, [inTree, drawn, headId])

  if (!drawn) return null
  const armed = !inTree || armedId === head.id
  const answer = (accepted: boolean, text?: string): void => {
    if (armed) settle(head, accepted, text)
  }
  const dialog = (
    <KeyboardInsetView
      style={styles.backdrop}
      // A touch landing in this window proves it is on screen, whatever the
      // platform reported: never re-present a dialog someone is using.
      onTouchStart={() => {
        shown(head)
      }}
      // The dialog's buttons sit BELOW its text field, so with a keyboard
      // up they were behind it — and on a multiline field there is no
      // return key to close it with. The operator could neither confirm
      // nor cancel: "non c'è modo di premere ok, la tastiera non scende
      // in nessun caso" (2026-09-08). Padded by the measured overlap, on
      // iOS and Android alike (a Modal's window is not resized for it).
    >
      {/* Tapping outside dismisses the KEYBOARD while it is up, and only
          then refuses the dialog. One tap that both closed the keyboard
          and threw the note away would be the same trap from the other
          side. */}
      <Pressable
        style={StyleSheet.absoluteFill}
        accessibilityRole="button"
        accessibilityLabel={head.kind === 'notice' ? head.dismissLabel : head.cancelLabel}
        onPress={() => {
          if (!armed) return
          if (keyboardUp) {
            Keyboard.dismiss()
            return
          }
          answer(false)
        }}
      />
      <View
        accessibilityRole="alert"
        style={[
          styles.card,
          {
            backgroundColor: colors.backgroundElevated,
            borderColor: colors.border,
          },
        ]}
      >
        <Text ref={titleRef} accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>
          {head.title}
        </Text>
        {head.message !== undefined && head.message.length > 0 ? (
          <Text style={[styles.message, { color: colors.foregroundMuted }]}>{head.message}</Text>
        ) : null}
        {head.kind === 'prompt' && head.presets.length > 0 ? (
          <View style={styles.presets}>
            {head.presets.map((preset) => {
              const on = presetSelected(draft, preset.phrase)
              return (
                <Pressable
                  key={preset.id}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={preset.phrase}
                  onPress={() => {
                    setDraft((current) => togglePreset(current, preset.phrase, !on))
                  }}
                  style={[
                    styles.preset,
                    {
                      borderColor: on ? colors.primary : colors.border,
                      backgroundColor: on ? `${colors.primary}22` : 'transparent',
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.presetLabel,
                      { color: on ? colors.primary : colors.foregroundMuted },
                    ]}
                  >
                    {preset.phrase}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        ) : null}
        {head.kind === 'prompt' ? (
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={head.placeholder}
            placeholderTextColor={colors.foregroundMuted}
            multiline={head.multiline}
            inputAccessoryViewID={
              Platform.OS === 'ios' && head.multiline ? KEYBOARD_ACCESSORY_ID : undefined
            }
            autoFocus
            accessibilityLabel={head.title}
            onSubmitEditing={() => {
              if (!head.multiline) answer(true, draft)
            }}
            style={[
              styles.input,
              head.multiline ? styles.inputMultiline : null,
              { color: colors.foreground, borderColor: colors.border },
            ]}
          />
        ) : null}
        <View style={styles.actions}>
          {head.kind !== 'notice' ? (
            <Pressable
              accessibilityRole="button"
              style={[styles.button, { borderColor: colors.border }]}
              onPress={() => answer(false)}
            >
              <Text style={[styles.buttonLabel, { color: colors.foregroundMuted }]}>
                {head.cancelLabel}
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            style={[
              styles.button,
              styles.buttonPrimary,
              {
                backgroundColor:
                  head.kind === 'confirm' && head.destructive ? colors.dangerFill : colors.primary,
              },
            ]}
            onPress={() => answer(true, draft)}
          >
            <Text
              style={[
                styles.buttonLabel,
                { color: head.kind === 'confirm' && head.destructive ? colors.dangerOn : colors.primaryForeground },
              ]}
            >
              {head.kind === 'confirm'
                ? head.confirmLabel
                : head.kind === 'prompt'
                  ? head.submitLabel
                  : head.dismissLabel}
            </Text>
          </Pressable>
        </View>
      </View>
      {/* A multiline field has no return key of its own, so iOS gets the
          native affordance for this: a bar docked to the keyboard, drawn
          by UIKit above it rather than a button competing for room
          inside the card. Android's system back key already closes the
          keyboard, so it needs nothing. */}
      {Platform.OS === 'ios' && head.kind === 'prompt' && head.multiline ? (
        <InputAccessoryView nativeID={KEYBOARD_ACCESSORY_ID}>
          <View style={[styles.accessoryBar, { backgroundColor: colors.surface }]}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                Keyboard.dismiss()
              }}
              style={styles.accessoryButton}
            >
              <Text style={[styles.accessoryLabel, { color: colors.primary }]}>
                {t('v2.common.done')}
              </Text>
            </Pressable>
          </View>
        </InputAccessoryView>
      ) : null}
    </KeyboardInsetView>
  )
  if (inTree) {
    return (
      <Animated.View
        key={head.id}
        testID="dialog-overlay"
        accessibilityViewIsModal
        // The two-finger scrub: a cancel, and a notice is dismissed.
        onAccessibilityEscape={() => answer(false)}
        style={styles.overlay}
        {...appearTransitions(reducedMotion)}
      >
        {dialog}
      </Animated.View>
    )
  }
  return (
    <AppModal
      name="dialog"
      // A new key is a new native presentation.
      key={`${String(head.id)}:${String(attempt)}`}
      visible
      onShow={() => {
        shown(head)
      }}
      transparent
      animationType="fade"
      supportedOrientations={MODAL_ORIENTATIONS}
      onRequestClose={() => settle(head, false)}
    >
      {dialog}
    </AppModal>
  )
}

const styles = StyleSheet.create({
  // Above everything else in the host's window.
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 10000 },
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    // ui-check-ok: modal scrim; no scrim token in tokens.ts yet (pre-existing)
    backgroundColor: 'rgba(0,0,0,0.55)',
    padding: SPACING.xl,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    borderRadius: RADIUS.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: SPACING.xl,
    gap: SPACING.md,
  },
  title: { fontSize: 16, fontWeight: '600' },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.lg,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
    fontSize: 14,
  },
  inputMultiline: { minHeight: 88, textAlignVertical: 'top' },
  accessoryBar: {
    alignItems: 'flex-end',
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
  },
  accessoryButton: { paddingVertical: 4, paddingHorizontal: 8 },
  accessoryLabel: { fontSize: 15, fontWeight: '600' },
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  preset: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  presetLabel: { fontSize: 12 },
  message: { fontSize: 14, lineHeight: 20 },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: SPACING.sm,
    marginTop: SPACING.sm,
  },
  button: {
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
  },
  buttonPrimary: { borderColor: 'transparent' },
  buttonLabel: { fontSize: 14, fontWeight: '600' },
})
