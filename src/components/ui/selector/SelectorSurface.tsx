/**
 * SelectorSurface — the ONE overlay a selector opens in. The presentation is
 * the shared rule's (`useSelectorPresentation`): on a compact window the
 * kit's {@link PickerSheet} (title, search row, a button that closes), on a
 * regular one the kit's {@link AnchoredMenu} on the trigger. Both hosts are
 * the existing ones, unchanged; this only chooses between them and puts the
 * same parts (search, header action, body) in each.
 */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { SelectorPresentation } from '@dominevo/ui-library/headless'

import { Check, X } from '../../../lib/icons.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { SPACING } from '../../../theme/tokens.js'
import { AnchoredMenu } from '../AnchoredMenu.js'
import { useHeldWhileOpen } from '../modal-close.js'
import { KeyboardAwareScrollView } from '../KeyboardInset.js'
import { PickerSearchRow, PickerSheet, PickerSheetButton, type PickerSheetSearch } from '../PickerSheet.js'
import type { AnchorRect, DropdownAlign } from '../dropdown-placement.js'

/** A windowed list in a popover needs a bound to window against. */
const POPOVER_WINDOW_HEIGHT = 320

export interface SelectorSurfaceProps {
  /** Title of the sheet, accessible name of the popover. */
  readonly label: string
  readonly visible: boolean
  readonly onClose: () => void
  readonly presentation: SelectorPresentation
  /** The trigger's box in the window; a popover is placed on it. */
  readonly anchor: AnchorRect | null
  readonly align?: DropdownAlign
  readonly minWidth?: number
  readonly estimatedHeight?: number
  /** Absent while there is nothing to search. */
  readonly search?: PickerSheetSearch
  /** The header action (All / Clear), shown in both presentations. */
  readonly headerAction?: React.ReactNode
  /**
   * The sheet's closing button reads "Done" (a live selection that stays open
   * while the operator ticks) instead of "Close" (a pick closes by itself).
   */
  readonly doneLabel?: string
  /**
   * Whether the surface scrolls its body. A windowed list is its own scroller (a `FlatList` inside
   * a `ScrollView` mounts every row), so it passes `false` and the body is only bounded.
   */
  readonly scroll?: boolean
  /** Controls drawn under the search row and above the list (filter chips, a count). */
  readonly toolbar?: React.ReactNode
  /** A line under the list. */
  readonly footer?: React.ReactNode
  readonly children: React.ReactNode
  readonly testID?: string
}

export function SelectorSurface({
  label,
  visible,
  onClose,
  presentation,
  anchor,
  align = 'start',
  minWidth = 280,
  estimatedHeight = 420,
  search,
  headerAction,
  doneLabel,
  scroll = true,
  toolbar,
  footer,
  children,
  testID,
}: SelectorSurfaceProps): React.JSX.Element | null {
  const { colors } = useTheme()
  const { t } = useTranslation()

  const sheet = presentation === 'sheet' || anchor === null

  // A popover needs the trigger's box; a caller that opens the surface from
  // somewhere with none (a picker mounted by its screen) gets the sheet, which
  // the kit's SheetModal draws as a centred dialog on the web.
  // Once open, the surface stays mounted and closes its Modal (planning#1777), in the shape it was open in.
  const shape = useHeldWhileOpen(sheet ? 'sheet' : 'card', visible)
  if (shape === null) return null
  if (shape === 'sheet') {
    return (
      <PickerSheet
        visible={visible}
        title={label}
        focusDialog={search?.autoFocus !== true}
        onClose={onClose}
        testID={testID}
        {...(search !== undefined ? { search } : {})}
        headerRight={
          <View style={styles.sheetHeaderRight}>
            {headerAction}
            {doneLabel !== undefined ? (
              <PickerSheetButton onPress={onClose} label={doneLabel} primary>
                <Check size={18} color={colors.primaryForeground} />
              </PickerSheetButton>
            ) : (
              <PickerSheetButton onPress={onClose} label={t('v2.common.close')}>
                <X size={18} color={colors.foreground} />
              </PickerSheetButton>
            )}
          </View>
        }
      >
        {toolbar}
        {scroll ? (
          <KeyboardAwareScrollView bounces={false} style={styles.sheetScroll} contentContainerStyle={styles.sheetBody}>
            {children}
          </KeyboardAwareScrollView>
        ) : (
          <View style={styles.sheetWindow}>{children}</View>
        )}
        {footer}
      </PickerSheet>
    )
  }

  return (
    <AnchoredMenu
      visible={visible}
      onRequestClose={onClose}
      anchor={anchor}
      align={align}
      minWidth={minWidth}
      estimatedHeight={estimatedHeight}
    >
      <View accessibilityLabel={label} testID={testID}>
        {search !== undefined ? (
          <View style={styles.popoverSearch}>
            <PickerSearchRow search={search} />
          </View>
        ) : null}
        {headerAction !== undefined && headerAction !== null ? (
          <View style={styles.popoverAction}>{headerAction}</View>
        ) : null}
        {toolbar}
        <View style={scroll ? styles.popoverBody : styles.popoverWindow}>{children}</View>
        {footer}
      </View>
    </AnchoredMenu>
  )
}

const styles = StyleSheet.create({
  popoverAction: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: SPACING.md, paddingTop: SPACING.sm },
  // No side padding: the card's inset is the rows' own. No width of its own: the card's width owns it; a body wider than the card
  // was cut at the card's right edge.
  popoverBody: { paddingBottom: SPACING.xs },
  popoverWindow: { maxHeight: POPOVER_WINDOW_HEIGHT },
  popoverSearch: { paddingTop: SPACING.sm },
  sheetBody: { paddingHorizontal: SPACING.lg, paddingBottom: SPACING.sm },
  sheetHeaderRight: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  sheetWindow: { flexShrink: 1, flexGrow: 1, paddingHorizontal: SPACING.lg, paddingBottom: SPACING.sm },
  sheetScroll: { flexShrink: 1 },
})
