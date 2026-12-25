/**
 * ActionSheet — a bottom sheet that asks "which one?": a title, a list of actions each with a one-line
 * description, and Cancel. For a choice that changes what a save does ("This event / This and following /
 * All events"), where a menu has no room to explain. A destructive choice is `tone: 'danger'`; a plain
 * yes / no is `useConfirm`'s, not this.
 *
 * Rows that do not fit the window scroll; the title and Cancel stay in view (planning#1577).
 *
 * Presentational: the caller closes the sheet in `onPress` or leaves it to `onClose`.
 */
import React from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { hapticTap } from '../../lib/haptics.js'
import { ChevronRight } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { ICON, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { Button } from './Button.js'
import { SheetHeader } from './SheetHeader.js'
import { SheetModal } from './SheetModal.js'

export interface ActionSheetAction {
  readonly id: string
  readonly label: string
  /** What happens, in one sentence. */
  readonly description?: string
  readonly tone?: 'neutral' | 'danger'
  readonly onPress: () => void
}

export interface ActionSheetProps {
  readonly visible: boolean
  readonly title: string
  readonly actions: readonly ActionSheetAction[]
  readonly onClose: () => void
  readonly testID?: string
}

export function ActionSheet({ visible, title, actions, onClose, testID }: ActionSheetProps): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  return (
    <SheetModal
      visible={visible}
      onClose={onClose}
      dialogLabel={title}
      testID={testID}
      sheetStyle={[styles.sheet, { backgroundColor: colors.backgroundElevated, paddingBottom: insets.bottom + SPACING.xl }]}
    >
      <SheetHeader title={title} onClose={onClose} />
      <ScrollView testID={testID === undefined ? undefined : `${testID}-rows`} style={styles.rows} alwaysBounceVertical={false}>
        {actions.map((action, index) => (
          <Pressable
            key={action.id}
            accessibilityRole="button"
            accessibilityLabel={action.label}
            testID={testID === undefined ? undefined : `${testID}-${action.id}`}
            onPress={() => {
              hapticTap()
              action.onPress()
            }}
            style={[styles.row, index > 0 ? { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth } : null]}
          >
            <View style={styles.text}>
              <Text style={[styles.label, { color: action.tone === 'danger' ? colors.danger : colors.foreground }]}>{action.label}</Text>
              {action.description !== undefined ? <Text style={[styles.description, { color: colors.foregroundMuted }]}>{action.description}</Text> : null}
            </View>
            <ChevronRight size={ICON.lg} color={colors.foregroundSubtle} />
          </Pressable>
        ))}
      </ScrollView>
      <Button label={t('v2.common.cancel')} kind="secondary" onPress={onClose} />
    </SheetModal>
  )
}

const styles = StyleSheet.create({
  // Same cap as the picker sheets; on the web the dialog frame sets its own.
  sheet: { maxHeight: '92%', paddingHorizontal: SPACING.xl, paddingTop: SPACING.xl, gap: SPACING.lg },
  // As tall as its rows, shorter when the sheet's cap says so.
  rows: { flexGrow: 0, flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.lg, paddingVertical: SPACING.lg },
  text: { flex: 1, minWidth: 0, gap: SPACING.xs },
  label: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.medium },
  description: { fontSize: TYPOGRAPHY.size.sm },
})
