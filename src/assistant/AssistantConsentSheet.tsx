/**
 * AssistantConsentSheet — asks once before a text, or a text and its photos, leaves the device (planning#1520): to the hub, or to the hub and
 * from there to an online service. The kit's sheet: a bottom sheet on a phone, a centred dialog on the web.
 *
 * Only Continue agrees. Every other way out (Not now, the backdrop, Esc, the back gesture) answers "declined", which
 * the caller does not store: the next tap may ask again. Opened only from a tap, by the caller.
 *
 * Presentational: the words are `assistant-consent-model.ts`.
 */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { AiConsentAnswer, AiEngineChoice } from '../plugins/kit-ai-types.js'
import { Button } from '../components/ui/Button.js'
import { SheetHeader } from '../components/ui/SheetHeader.js'
import { SheetModal } from '../components/ui/SheetModal.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { assistantConsentText, type AssistantConsentReach } from './assistant-consent-model.js'
import type { AssistantDeviceNoun } from './assistant-wording.js'
import { useAssistantDeviceWord } from './use-assistant-device.js'

export interface AssistantConsentSheetProps {
  readonly visible: boolean
  readonly reach: AssistantConsentReach
  /** Photos go with the text: the sheet says so. Required, so no caller can forget to say it. */
  readonly photos: boolean
  /** The kind of provider the text goes to, on a line of its own; `null` when the hub did not say it. */
  readonly provider: string | null
  /** What the person picked on the Assistant page: with "Your hub" the sheet does not say this device cannot. */
  readonly engineChoice: AiEngineChoice
  /** Called once per closing: `granted` from Continue, `declined` from anything else. */
  readonly onAnswer: (answer: AiConsentAnswer) => void
  /** Overrides the platform's noun (a preview). */
  readonly device?: AssistantDeviceNoun
  readonly testID?: string
}

export function AssistantConsentSheet({ visible, reach, photos, provider, engineChoice, onAnswer, device, testID }: AssistantConsentSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const deviceWord = useAssistantDeviceWord(device)
  const text = assistantConsentText(reach, engineChoice, photos)
  const title = t(text.titleKey)
  const body = text.leadKey === null ? t(text.bodyKey) : `${t(text.leadKey, { device: deviceWord })} ${t(text.bodyKey)}`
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
      <Text style={[styles.text, { color: colors.foregroundMuted }]}>{body}</Text>
      {provider !== null && <Text style={[styles.text, { color: colors.foregroundMuted }]}>{t('v2.assistant.consent.provider', { provider })}</Text>}
      <Text style={[styles.text, { color: colors.foregroundMuted }]}>{t(text.logKey)}</Text>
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
  text: { fontSize: TYPOGRAPHY.size.md, lineHeight: 20, fontWeight: TYPOGRAPHY.weight.regular },
  buttons: { gap: SPACING.md, paddingTop: SPACING.sm },
})
