/**
 * AssistantNotice — the row an app shows in place of its assistant button when nothing can run (planning#1520).
 *
 * One card, the same in every app: a sentence that says why, and under it the one thing the person can do when there
 * is one ("How to download it", "Open settings"). The action is drawn only when the app gives its callback. The
 * sentence wraps freely, so a large text size makes the card taller and cuts nothing.
 *
 * Presentational: the texts are `assistant-notice-model.ts`, the cause is the app's `availability(...)` answer.
 */
import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { hapticTap } from '../lib/haptics.js'
import { useTheme } from '../theme/theme-provider.js'
import { accentInk, CONTROL, RADIUS, SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { assistantNoticeText, type AssistantDeviceOnly, type AssistantNoticeAction, type AssistantNoticeCause } from './assistant-notice-model.js'
import { LANGUAGE_SUBJECT_KEYS, languageSubjectForm, type AssistantDeviceNoun } from './assistant-wording.js'
import { useAssistantDeviceWord } from './use-assistant-device.js'

export interface AssistantNoticeProps {
  readonly cause: AssistantNoticeCause
  /** The missing language's name in the language of the screen, as a dictionary writes it ("tedesco", "German"). */
  readonly languageName?: string
  /** The person picked "Your hub" themselves, so the text does not speak for this device. */
  readonly hubChosen?: boolean
  /** The hub was never a candidate: the person's own "Only this device", or the app's limit on where the text may go. */
  readonly deviceOnly?: AssistantDeviceOnly
  /** Opens the system's own instructions for downloading a language. */
  readonly onHowToDownload?: () => void
  /** Opens the shell's Assistant page. */
  readonly onOpenSettings?: () => void
  /** Overrides the platform's noun (a preview). */
  readonly device?: AssistantDeviceNoun
  readonly testID?: string
}

export function AssistantNotice({ cause, languageName, hubChosen = false, deviceOnly, onHowToDownload, onOpenSettings, device, testID }: AssistantNoticeProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors, mode } = useTheme()
  const deviceWord = useAssistantDeviceWord(device)
  const named = languageName !== undefined && languageName.trim() !== ''
  const notice = assistantNoticeText(cause, { hubChosen, languageNamed: named, deviceOnly: deviceOnly ?? null })
  const language = named ? t(LANGUAGE_SUBJECT_KEYS[languageSubjectForm(languageName)], { language: languageName }) : ''
  const handlers: Readonly<Record<AssistantNoticeAction, (() => void) | undefined>> = {
    'how-to-download': onHowToDownload,
    'open-settings': onOpenSettings,
  }
  const run = notice.action === null ? undefined : handlers[notice.action]
  const actionLabel = notice.actionKey === null ? '' : t(notice.actionKey)
  const drawn = run !== undefined
  return (
    <View testID={testID} style={[styles.card, drawn ? styles.cardWithAction : null, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text accessibilityRole="text" style={[styles.text, { color: colors.foreground }]}>
        {t(notice.textKey, { device: deviceWord, language })}
      </Text>
      {run === undefined ? null : (
        <Pressable
          testID={testID === undefined ? undefined : `${testID}-action`}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          onPress={() => {
            hapticTap()
            run()
          }}
          style={styles.action}
        >
          {/* The accent's ink, not `primary`: amber is too pale for text on a light card. */}
          <Text style={[styles.actionText, { color: accentInk(mode) }]}>{actionLabel}</Text>
        </Pressable>
      )}
    </View>
  )
}

/** Line height (pt) of the sentence and of the action under it. */
const ACTION_LINE_HEIGHT = 20

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: RADIUS.lg, paddingHorizontal: SPACING.xl, paddingVertical: SPACING.lg },
  // The action's own box reaches the card's lower edge: its text keeps the sentence's distance from the border.
  cardWithAction: { paddingBottom: 0 },
  text: { fontSize: TYPOGRAPHY.size.md, lineHeight: ACTION_LINE_HEIGHT, fontWeight: TYPOGRAPHY.weight.regular },
  // One line of text under the sentence, in a box of a control's height on every platform (a hit slop does nothing
  // on the web): the text sits in its middle, so the box adds no visible space beyond the gap it replaces.
  action: { alignSelf: 'flex-start', minHeight: CONTROL.lg, minWidth: CONTROL.lg, justifyContent: 'center' },
  actionText: { fontSize: TYPOGRAPHY.size.md, lineHeight: ACTION_LINE_HEIGHT, fontWeight: TYPOGRAPHY.weight.medium },
})
