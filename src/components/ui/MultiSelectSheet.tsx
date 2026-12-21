/**
 * MultiSelectSheet — a sheet that picks SEVERAL options from a short list (the reminders to add, the
 * calendars to show). Each row has a check; the choice is staged in the sheet and leaves it only with Done,
 * so Cancel (the close button) changes nothing. The list is the caller's, with an optional description under
 * each label; a search or grouping is `PickerSheet`'s job, not this one's.
 */
import React, { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { hapticTap } from '../../lib/haptics.js'
import { Check } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { ICON, RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { Button } from './Button.js'
import { toggleMember } from './chip-selection-model.js'
import { SheetHeader } from './SheetHeader.js'
import { SheetModal } from './SheetModal.js'

export interface MultiSelectOption {
  readonly id: string
  readonly label: string
  readonly description?: string
}

export interface MultiSelectSheetProps {
  readonly visible: boolean
  readonly title: string
  readonly options: readonly MultiSelectOption[]
  /** The ids checked when the sheet opens. */
  readonly selected: readonly string[]
  readonly onDone: (selected: readonly string[]) => void
  readonly onClose: () => void
  readonly testID?: string
}

export function MultiSelectSheet({ visible, ...rest }: MultiSelectSheetProps): React.JSX.Element {
  // The staged choice is state of an open sheet: mounting it per opening starts every opening from the caller's value.
  return visible ? <OpenMultiSelect {...rest} /> : <></>
}

function OpenMultiSelect({ title, options, selected, onDone, onClose, testID }: Omit<MultiSelectSheetProps, 'visible'>): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const [staged, setStaged] = useState<readonly string[]>(selected)
  const universe = options.map((o) => o.id)
  return (
    <SheetModal
      visible
      onClose={onClose}
      dialogLabel={title}
      testID={testID}
      sheetStyle={[styles.sheet, { backgroundColor: colors.backgroundElevated, paddingBottom: insets.bottom + SPACING.xl }]}
    >
      <SheetHeader title={title} onClose={onClose} />
      <View>
        {options.map((option, index) => {
          const on = staged.includes(option.id)
          return (
            <Pressable
              key={option.id}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={option.label}
              onPress={() => {
                hapticTap()
                setStaged(toggleMember(staged, option.id, universe))
              }}
              style={[styles.row, index > 0 ? { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth } : null]}
            >
              <View style={styles.text}>
                <Text style={[styles.label, { color: colors.foreground }]}>{option.label}</Text>
                {option.description !== undefined ? <Text style={[styles.description, { color: colors.foregroundMuted }]}>{option.description}</Text> : null}
              </View>
              <View style={[styles.box, { borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primary : undefined }]}>
                {on ? <Check size={ICON.md} color={colors.primaryForeground} /> : null}
              </View>
            </Pressable>
          )
        })}
      </View>
      <Button label={t('v2.common.done')} onPress={() => onDone(staged)} />
    </SheetModal>
  )
}

const styles = StyleSheet.create({
  sheet: { paddingHorizontal: SPACING.xl, paddingTop: SPACING.xl, gap: SPACING.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.lg, paddingVertical: SPACING.lg },
  text: { flex: 1, minWidth: 0, gap: SPACING.xs },
  label: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.medium },
  description: { fontSize: TYPOGRAPHY.size.sm },
  box: { width: 22, height: 22, borderRadius: RADIUS.sm, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
})
