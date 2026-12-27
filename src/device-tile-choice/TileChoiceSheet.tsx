/**
 * The sheet of one Tile row (planning#1420): Automatic first, then what the hub offers. A single choice applies and
 * closes; the other controls are several, each tap applies and the sheet stays, numbered in the order they sit on the
 * tile.
 */
import React from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { TILE_SECONDARY_MAX, type TileChoiceControlKind, type TileChoiceOptions } from '@dominevo/types/client'

import { Row } from '../components/ui/Row.js'
import { Section } from '../components/ui/Section.js'
import { SheetHeader } from '../components/ui/SheetHeader.js'
import { SheetModal } from '../components/ui/SheetModal.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { sheetOptions, type SheetOption, type TileChoiceRowId } from './tile-choice-model.js'

const TITLE_KEYS = {
  value: 'v2.deviceTile.value.label',
  control: 'v2.deviceTile.control.label',
  others: 'v2.deviceTile.others.label',
} as const satisfies Record<TileChoiceRowId, string>

const KIND_KEYS = {
  toggle: 'v2.deviceTile.kind.toggle',
  stepper: 'v2.deviceTile.kind.stepper',
  modes: 'v2.deviceTile.kind.modes',
} as const satisfies Record<TileChoiceControlKind, string>

export interface TileChoiceSheetProps {
  /** The row whose sheet is open; `null` = closed. */
  readonly row: TileChoiceRowId | null
  readonly options: TileChoiceOptions
  /** A pick is being sent: the options wait. */
  readonly saving: boolean
  /** The last pick of THIS row was not taken by the hub. */
  readonly failed: boolean
  readonly onPick: (row: TileChoiceRowId, key: string | null) => void
  readonly onClose: () => void
}

export function TileChoiceSheet({ row, options, saving, failed, onPick, onClose }: TileChoiceSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  if (row === null) return <></>
  const title = t(TITLE_KEYS[row])
  const list = sheetOptions(options, row)
  const several = row === 'others'
  const descriptionOf = (option: SheetOption): string | undefined => {
    if (option.key === null) return option.now.length === 0 ? undefined : t('v2.deviceTile.now', { value: option.now.join(', ') })
    if (option.display !== null) return option.display
    return option.controlKind === null ? undefined : t(KIND_KEYS[option.controlKind])
  }
  return (
    <SheetModal
      visible
      onClose={onClose}
      dialogLabel={title}
      testID={`tile-choice-sheet-${row}`}
      sheetStyle={[styles.sheet, { backgroundColor: colors.backgroundElevated, paddingBottom: insets.bottom + SPACING.xl }]}
    >
      <SheetHeader title={title} onClose={onClose} />
      <ScrollView contentContainerStyle={styles.body}>
        {several ? (
          <Text style={[styles.note, { color: colors.foregroundSubtle }]}>{t('v2.deviceTile.others.note', { max: TILE_SECONDARY_MAX })}</Text>
        ) : null}
        <Section>
          <View accessibilityRole={several ? undefined : 'radiogroup'}>
            {list.map((option, index) => (
              <Row
                key={option.key ?? 'automatic'}
                label={option.label ?? t('v2.deviceTile.automatic')}
                description={descriptionOf(option)}
                checked={option.chosen}
                multiple={several && option.key !== null}
                badge={option.order === null ? undefined : String(option.order)}
                disabled={saving || option.disabled}
                onPress={() => onPick(row, option.key)}
                last={index === list.length - 1}
                testID={`tile-choice-option-${option.key ?? 'automatic'}`}
              />
            ))}
          </View>
        </Section>
      </ScrollView>
      {failed ? (
        <Text style={[styles.note, { color: colors.danger }]} accessibilityRole="alert" testID="tile-choice-sheet-failed">
          {t('v2.deviceTile.saveFailed')}
        </Text>
      ) : null}
    </SheetModal>
  )
}

const styles = StyleSheet.create({
  sheet: { paddingHorizontal: SPACING.xl, paddingTop: SPACING.xl, gap: SPACING.lg },
  body: { gap: SPACING.lg },
  note: { fontSize: TYPOGRAPHY.size.sm, lineHeight: 16, paddingHorizontal: SPACING.sm },
})
