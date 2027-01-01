/**
 * DoorbellRingSheet — what a doorbell press does on one phone: four choices with a line each, the one in force ticked.
 * A choice applies at once. One that cannot be taken is inert and says why.
 */
import React from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { ringOptions, type RingChoice, type RingOption, type RingPhone } from '../../../data/doorbell-ring.js'
import { hapticTap } from '../../../lib/haptics.js'
import { Ban, Bell, Phone, Plus, type LucideIcon } from '../../../lib/icons.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { accentInk, ICON, RADIUS, SPACING } from '../../../theme/tokens.js'
import { Row } from '../../ui/Row.js'
import { SheetHeader } from '../../ui/SheetHeader.js'
import { SheetModal } from '../../ui/SheetModal.js'
import { RING_BLOCK_KEYS, RING_CHOICE_KEYS } from './doorbell-ring-keys.js'

const CHOICE_ICONS: Readonly<Record<RingChoice, LucideIcon>> = { off: Ban, notification: Bell, call: Phone, both: Plus }

export interface DoorbellRingSheetProps {
  readonly visible: boolean
  readonly phone: RingPhone
  readonly onChoose: (choice: RingChoice) => void
  readonly onClose: () => void
}

export function DoorbellRingSheet({ visible, phone, onChoose, onClose }: DoorbellRingSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors, mode } = useTheme()
  const insets = useSafeAreaInsets()
  const explain = (option: RingOption): string => {
    if (option.blocked !== null) return t(RING_BLOCK_KEYS[option.blocked])
    return t(option.callOnly ? 'v2.doorbellRing.detail.bothCallOnly' : RING_CHOICE_KEYS[option.choice].detail)
  }

  return (
    <SheetModal
      visible={visible}
      onClose={onClose}
      scrimColor={colors.scrim}
      backdropLabel={t('v2.common.close')}
      dialogLabel={phone.label}
      testID="doorbell-ring-sheet"
      sheetStyle={[styles.sheet, { backgroundColor: colors.backgroundElevated, paddingBottom: insets.bottom + SPACING.xl }]}
    >
      <View style={styles.header}>
        <SheetHeader title={phone.label} onClose={onClose} />
      </View>
      <ScrollView style={styles.choices} alwaysBounceVertical={false}>
        <View accessibilityRole="radiogroup">
          {ringOptions(phone).map((option, index, all) => {
            const Icon = CHOICE_ICONS[option.choice]
            const ink = option.blocked !== null ? colors.foregroundSubtle : option.selected ? accentInk(mode) : colors.foregroundMuted
            return (
              <Row
                key={option.choice}
                label={t(RING_CHOICE_KEYS[option.choice].label)}
                description={explain(option)}
                leading={<Icon size={ICON.lg} color={ink} />}
                checked={option.selected}
                disabled={option.blocked !== null}
                wrap
                last={index === all.length - 1}
                onPress={() => {
                  hapticTap()
                  onClose()
                  if (!option.selected) onChoose(option.choice)
                }}
                testID={`doorbell-ring-choice-${option.choice}`}
              />
            )
          })}
        </View>
      </ScrollView>
    </SheetModal>
  )
}

const styles = StyleSheet.create({
  sheet: { maxHeight: '92%', paddingTop: SPACING.xl, borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl },
  header: { paddingHorizontal: SPACING.xl },
  choices: { flexGrow: 0, flexShrink: 1 },
})
