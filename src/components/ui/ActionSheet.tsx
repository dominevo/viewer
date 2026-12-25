/**
 * ActionSheet — a bottom sheet that asks "which one?": a title, a list of actions each with a one-line
 * description, and Cancel. For a choice that changes what a save does ("This event / This and following /
 * All events"), where a menu has no room to explain. A destructive choice is `tone: 'danger'`; a plain
 * yes / no is `useConfirm`'s, not this.
 *
 * Rows that do not fit the window scroll; the title and Cancel stay in view, and the last row in sight is cut in half
 * so that it is plain there are more (planning#1577).
 *
 * Presentational: the caller closes the sheet in `onPress` or leaves it to `onClose`.
 */
import React, { useState } from 'react'
import { Dimensions, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { hapticTap } from '../../lib/haptics.js'
import { ChevronRight } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { ICON, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { peekHeight } from './action-sheet-model.js'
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

/** The height the sheet left for the rows, and the window and number of rows it was measured with. */
interface MeasuredRoom {
  readonly for: string
  readonly height: number
}

interface RowsPeek {
  readonly maxHeight: number | undefined
  readonly onRowLayout: (id: string, event: LayoutChangeEvent) => void
  readonly onRowsLayout: (event: LayoutChangeEvent) => void
}

/** Measures the rows and the room they have, and caps the view half-way through a row when they do not all fit. */
function useRowsPeek(actions: readonly ActionSheetAction[]): RowsPeek {
  const { height: windowHeight } = useWindowDimensions()
  const [heights, setHeights] = useState<Readonly<Record<string, number>>>({})
  const [room, setRoom] = useState<MeasuredRoom | null>(null)
  // Another window or list leaves another room: the cap comes off, and the view is measured again.
  const roomKey = (height: number): string => `${height}:${actions.length}`
  const rowHeights = actions.flatMap(({ id }) => heights[id] ?? [])
  const maxHeight = room?.for === roomKey(windowHeight) && rowHeights.length === actions.length ? peekHeight(rowHeights, room.height) : undefined
  return {
    maxHeight,
    onRowLayout: (id, { nativeEvent }) => {
      const { height } = nativeEvent.layout
      setHeights((before) => (before[id] === height ? before : { ...before, [id]: height }))
    },
    onRowsLayout: ({ nativeEvent }) => {
      const { height } = nativeEvent.layout
      // A capped view reports its cap, which is not the room it has. A resize can report the new room before this is
      // drawn for the new window, and only once, so the window is read here and not taken from the last render.
      if (maxHeight === undefined || Math.abs(height - maxHeight) > 1) setRoom({ for: roomKey(Dimensions.get('window').height), height })
    },
  }
}

export function ActionSheet({ visible, title, actions, onClose, testID }: ActionSheetProps): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const { maxHeight, onRowLayout, onRowsLayout } = useRowsPeek(actions)
  return (
    <SheetModal
      visible={visible}
      onClose={onClose}
      dialogLabel={title}
      testID={testID}
      sheetStyle={[styles.sheet, { backgroundColor: colors.backgroundElevated, paddingBottom: insets.bottom + SPACING.xl }]}
    >
      <SheetHeader title={title} onClose={onClose} />
      <ScrollView testID={testID === undefined ? undefined : `${testID}-rows`} style={[styles.rows, { maxHeight }]} onLayout={onRowsLayout} alwaysBounceVertical={false}>
        {actions.map((action, index) => (
          <Pressable
            key={action.id}
            accessibilityRole="button"
            accessibilityLabel={action.label}
            testID={testID === undefined ? undefined : `${testID}-${action.id}`}
            onLayout={(event) => onRowLayout(action.id, event)}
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
