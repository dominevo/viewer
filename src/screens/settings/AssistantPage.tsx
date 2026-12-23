/**
 * Settings → Assistant (planning#1520): whether the apps may use the assistant, where it works, and what there is
 * right now on this device and on the hub.
 *
 * Presentational: the choices and the three answers come in as props. An answer that has not arrived (`unknown`) is
 * the row's loading look, never "not available". The texts name the device they are read on ("this phone", or "this
 * device" on a tablet, the web and the desktop).
 *
 * Not offered yet: `ASSISTANT_PAGE_LISTED` in `settings-pages.ts` keeps it out of the list and the routes.
 */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { AiAvailability, AiEngineChoice } from '../../plugins/kit-ai-types.js'
import { ASSISTANT_ENGINE_CHOICES, type AssistantSettings } from '../../store/assistant-settings.js'
import { languageLine, type AssistantDeviceNoun } from '../../assistant/assistant-wording.js'
import {
  ASSISTANT_STATUS_ROW_LABEL_KEYS,
  ASSISTANT_STATUS_ROWS,
  assistantHubHintKey,
  assistantStateKey,
  type AssistantStatusRow,
} from '../../assistant/assistant-status-model.js'
import { useAssistantDeviceWord } from '../../assistant/use-assistant-device.js'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { SkeletonBox } from '../../components/ui/SkeletonBox.js'
import { ToggleRow } from '../../components/ui/ToggleRow.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'

export interface AssistantPageProps {
  readonly settings: AssistantSettings
  readonly onEnabledChange: (enabled: boolean) => void
  readonly onEngineChoiceChange: (choice: AiEngineChoice) => void
  /** What this device's text model answers. */
  readonly deviceText: AiAvailability
  /** What this device's translator answers. */
  readonly deviceTranslation: AiAvailability
  /** The translator's downloaded languages, named in the language of the screen ("italiano", "tedesco"). */
  readonly translationLanguages: readonly string[]
  /** What the hub answers. */
  readonly hub: AiAvailability
  /** Overrides the platform's noun (a preview). */
  readonly device?: AssistantDeviceNoun
}

const CHOICE_LABEL_KEYS: Readonly<Record<AiEngineChoice, string>> = {
  automatic: 'v2.assistant.choiceAutomatic',
  device: 'v2.assistant.choiceDevice',
  hub: 'v2.assistant.choiceHub',
}
const CHOICE_HINT_KEYS: Readonly<Record<AiEngineChoice, string>> = {
  automatic: 'v2.assistant.choiceAutomaticHint',
  device: 'v2.assistant.choiceDeviceHint',
  hub: 'v2.assistant.choiceHubHint',
}

/** Width and height (pt) of the bar that stands for a state word still unanswered. */
const PENDING_WIDTH = 72
const PENDING_HEIGHT = 14

export function AssistantPage({
  settings,
  onEnabledChange,
  onEngineChoiceChange,
  deviceText,
  deviceTranslation,
  translationLanguages,
  hub,
  device,
}: AssistantPageProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const deviceWord = useAssistantDeviceWord(device)
  const answers: Readonly<Record<AssistantStatusRow, AiAvailability>> = {
    'device-text': deviceText,
    'device-translation': deviceTranslation,
    hub,
  }
  const hubHintKey = assistantHubHintKey(hub)
  const hints: Readonly<Record<AssistantStatusRow, string>> = {
    'device-text': '',
    'device-translation': deviceTranslation.state === 'available' ? languageLine(translationLanguages) : '',
    hub: hubHintKey === null ? '' : t(hubHintKey),
  }
  const where = t('v2.assistant.where')
  return (
    <>
      <Section testID="assistant-switch">
        {/* save-discard: a device-level switch, applied at once like the page's siblings (vibration, beta updates) */}
        <ToggleRow
          label={t('v2.assistant.use')}
          description={t('v2.assistant.useHint')}
          value={settings.enabled}
          onValueChange={onEnabledChange}
          switchTestID="assistant-enabled"
          last
        />
      </Section>
      <Section title={where} testID="assistant-where">
        <View accessibilityRole="radiogroup" accessibilityLabel={where}>
          {ASSISTANT_ENGINE_CHOICES.map((choice, index) => (
            <Row
              key={choice}
              label={t(CHOICE_LABEL_KEYS[choice], { device: deviceWord })}
              description={t(CHOICE_HINT_KEYS[choice], { device: deviceWord })}
              checked={settings.engineChoice === choice}
              onPress={() => onEngineChoiceChange(choice)}
              last={index === ASSISTANT_ENGINE_CHOICES.length - 1}
              wrap
              testID={`assistant-choice-${choice}`}
            />
          ))}
        </View>
      </Section>
      <View style={styles.withFooter}>
        <Section title={t('v2.assistant.now')} testID="assistant-now">
          {ASSISTANT_STATUS_ROWS.map((row, index) => {
            const stateKey = assistantStateKey(row, answers[row])
            const hint = hints[row]
            return (
              <Row
                key={row}
                label={t(ASSISTANT_STATUS_ROW_LABEL_KEYS[row], { device: deviceWord })}
                {...(hint === '' ? {} : { description: hint })}
                right={
                  stateKey === null ? (
                    <View accessible accessibilityRole="text" accessibilityLabel={t('v2.assistant.state.checking')} testID={`assistant-state-${row}`}>
                      <SkeletonBox style={styles.pending} />
                    </View>
                  ) : (
                    <Text testID={`assistant-state-${row}`} style={[styles.state, { color: colors.foregroundMuted }]}>
                      {t(stateKey, { device: deviceWord })}
                    </Text>
                  )
                }
                last={index === ASSISTANT_STATUS_ROWS.length - 1}
                wrap
                testID={`assistant-row-${row}`}
              />
            )
          })}
        </Section>
        <Text style={[styles.footer, { color: colors.foregroundSubtle }]}>{t('v2.assistant.footer', { device: deviceWord })}</Text>
      </View>
    </>
  )
}

const styles = StyleSheet.create({
  withFooter: { gap: SPACING.md },
  // Wraps under a large text size instead of pushing the label out: at most half the row, aligned to its end.
  state: { flexShrink: 1, maxWidth: '50%', textAlign: 'right', fontSize: TYPOGRAPHY.size.md },
  // The kit's skeleton fills its parent by default: in a row it is laid out in the flow.
  pending: { position: 'relative', width: PENDING_WIDTH, height: PENDING_HEIGHT, borderRadius: RADIUS.sm },
  footer: { fontSize: TYPOGRAPHY.size.sm, lineHeight: 17, paddingHorizontal: SPACING.xs },
})
