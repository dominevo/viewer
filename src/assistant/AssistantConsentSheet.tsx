/**
 * AssistantConsentSheet — asks before a text, a chat or its photos leave the device (planning#1520, #1665): to the hub,
 * or through it to an online service. The kit's sheet: a bottom sheet on a phone, a centred dialog on the web.
 *
 * Only Continue agrees. Every other way out (Not now, the backdrop, Esc, the back gesture) answers "declined", which
 * the caller does not store: the next tap may ask again. Opened only from a tap, by the caller.
 *
 * The words scroll and the buttons do not: with a large text, or many who may answer, both stay in reach.
 *
 * Presentational: the words are `assistant-consent-model.ts`.
 */
import React from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { AiSheetFacts } from '../plugins/kit-ai-sheet.js'
import type { AiConsentAnswer } from '../plugins/kit-ai-types.js'
import { Badge } from '../components/ui/Badge.js'
import { Button } from '../components/ui/Button.js'
import { Row } from '../components/ui/Row.js'
import { Section } from '../components/ui/Section.js'
import { SheetHeader } from '../components/ui/SheetHeader.js'
import { SheetModal } from '../components/ui/SheetModal.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { assistantConsentText, type AssistantConsentRow } from './assistant-consent-model.js'
import type { AssistantDeviceNoun } from './assistant-wording.js'
import { useAssistantDeviceWord } from './use-assistant-device.js'

export interface AssistantConsentSheetProps {
  readonly visible: boolean
  /** What is asked, and about whom. */
  readonly facts: AiSheetFacts
  /** Called once per closing: `granted` from Continue, `declined` from anything else. */
  readonly onAnswer: (answer: AiConsentAnswer) => void
  /** Overrides the platform's noun (a preview). */
  readonly device?: AssistantDeviceNoun
  readonly testID?: string
}

export function AssistantConsentSheet({ visible, facts, onAnswer, device, testID }: AssistantConsentSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const deviceWord = useAssistantDeviceWord(device)
  const text = assistantConsentText(facts)
  const title = t(text.titleKey)
  const nameOf = ({ name, nameKey }: AssistantConsentRow): string => name ?? t(nameKey)
  const sentence = t(text.bodyKey, text.named === null ? {} : { provider: nameOf(text.named) })
  const body = text.leadKey === null ? sentence : `${t(text.leadKey, { device: deviceWord })} ${sentence}`
  const decline = (): void => onAnswer('declined')
  return (
    <SheetModal
      visible={visible}
      onClose={decline}
      dialogLabel={title}
      focusDialog
      testID={testID}
      sheetStyle={[styles.sheet, { backgroundColor: colors.backgroundElevated, paddingBottom: insets.bottom + SPACING.xl }]}
    >
      <SheetHeader title={title} />
      <ScrollView style={styles.scroll} contentContainerStyle={styles.words}>
        <Text style={[styles.text, { color: colors.foregroundMuted }]}>{body}</Text>
        {text.rows.length > 0 && (
          <Section sunken>
            {text.rows.map((row, index) => (
              <Row
                key={index}
                label={nameOf(row)}
                wrap
                last={index === text.rows.length - 1}
                {...(row.usesYourData ? { description: t('v2.assistant.consent.usesYourData') } : {})}
                {...(row.isNew ? { right: <Badge label={t('v2.assistant.consent.isNew')} tone="info" look="tint" size="sm" /> } : {})}
              />
            ))}
          </Section>
        )}
        {text.noteKeys.map((key) => (
          <Text key={key} style={[styles.text, { color: colors.foregroundMuted }]}>
            {t(key)}
          </Text>
        ))}
      </ScrollView>
      <View style={styles.buttons}>
        <Button
          label={t('v2.assistant.consent.continue')}
          size="lg"
          onPress={() => onAnswer('granted')}
          testID={testID === undefined ? undefined : `${testID}-continue`}
        />
        <Button
          label={t('v2.assistant.consent.notNow')}
          kind="secondary"
          size="lg"
          onPress={decline}
          testID={testID === undefined ? undefined : `${testID}-not-now`}
        />
      </View>
    </SheetModal>
  )
}

const styles = StyleSheet.create({
  sheet: { paddingHorizontal: SPACING.xl, paddingTop: SPACING.xl, gap: SPACING.lg },
  scroll: { flexGrow: 0, flexShrink: 1 },
  words: { gap: SPACING.lg },
  text: { fontSize: TYPOGRAPHY.size.md, lineHeight: 20, fontWeight: TYPOGRAPHY.weight.regular },
  buttons: { gap: SPACING.md, paddingTop: SPACING.sm },
})
