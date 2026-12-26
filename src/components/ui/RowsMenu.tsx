/**
 * RowsMenu — THE menu of rows (planning#1632): every `⋯`, every row menu, every "one of these" list. The caller gives the
 * rows and the button's box; this decides how they open, by the rule the filters follow (`useSelectorPresentation`): a
 * sheet on a compact window, the glass card on the button on a wider one. The sheet is `SheetModal`'s: it comes up from the
 * bottom in the phone app, and is a centred dialog in a browser, a phone's included. No caller states a presentation. With
 * no button to hang on (`anchor` null: a long press on a poster) it is the sheet at every width.
 *
 * Picking an ACTION closes the menu FIRST and then runs. On a phone "closed" means gone: iOS refuses to present a sheet, a
 * dialog or the share window while another one is on screen or leaving it, and the action would be lost with no error. So
 * the action waits for `SheetModal`'s `onClosed`, and the menu is still `visible` to its caller until then: a caller that
 * mounts it only while open does not cut its own action short. The web refuses nothing and needs the press itself (the
 * clipboard, a file picker), so there it runs at once.
 *
 * Picking an ANSWER (a row that states `selected`) changes a value and presents nothing: it runs at once, while the sheet
 * is still leaving.
 *
 * What is NOT this: a popover of content (activity, device facts), a menu over a live picture or a timeline that a sheet
 * would cover (both `AnchoredMenu`), a choice that needs a sentence for each answer (`ActionSheet`).
 */
import React, { useEffect, useRef, useState } from 'react'
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { hapticTap } from '../../lib/haptics.js'
import { Check, X, type LucideIcon } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { accentInk, CONTROL, ICON, MENU, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { AnchoredMenu } from './AnchoredMenu.js'
import type { AnchorRect, DropdownAlign } from './dropdown-placement.js'
import { MenuRow } from './MenuRow.js'
import { PickerSheet, PickerSheetButton } from './PickerSheet.js'
import { useSelectorPresentation } from './selector/use-selector-presentation.js'

export interface RowsMenuItem {
  readonly id: string
  readonly label: string
  readonly icon?: LucideIcon
  /** A second, muted line. */
  readonly description?: string
  readonly destructive?: boolean
  /** Drawn dimmed and inert (a job of the same kind is already running). */
  readonly disabled?: boolean
  /** Stated only by a row that is an ANSWER (one of several, or on / off): the ticked one is true. Its `onPress` only sets a value. */
  readonly selected?: boolean
  /** Drawn at the end of the row in place of the tick (a sort's direction). */
  readonly trailing?: React.ReactNode
  /** The menu stays up after a pick (a switch, a sort that a second tap turns round). */
  readonly keepOpen?: boolean
  readonly onPress: () => void
  readonly testID?: string
}

/** A muted title over the rows that follow it. */
export interface RowsMenuHeading {
  readonly id: string
  readonly heading: string
}

export type RowsMenuRow = RowsMenuItem | RowsMenuHeading

export interface RowsMenuProps {
  readonly visible: boolean
  readonly onClose: () => void
  /** The button's accessible name: the sheet's title, the card's spoken name. */
  readonly label: string
  /** A second line under the sheet's title. */
  readonly subtitle?: string
  readonly rows: readonly RowsMenuRow[]
  /** The button's box in the window; `null` with no button. */
  readonly anchor: AnchorRect | null
  /** The side of the button the card lines up with. */
  readonly align?: DropdownAlign
  /** The least width of the card. */
  readonly minWidth?: number
  /** Several rows can be ticked at once (switches), rather than one of them. */
  readonly multiple?: boolean
  readonly testID?: string
}

/** What a row does when it is picked: close and run, or just run. */
type Pick = (item: RowsMenuItem) => void

const HEADING_ESTIMATE = 28
const DESCRIPTION_ESTIMATE = 18

/** The card's height before it is measured. */
function estimatedHeight(rows: readonly RowsMenuRow[]): number {
  return rows.reduce(
    (sum, row) => sum + ('heading' in row ? HEADING_ESTIMATE : CONTROL.lg + (row.description === undefined ? 0 : DESCRIPTION_ESTIMATE)),
    2 * MENU.inset,
  )
}

export function RowsMenu(props: RowsMenuProps): React.JSX.Element | null {
  const presentation = useSelectorPresentation()
  if (!props.visible) return null
  if (presentation === 'sheet' || props.anchor === null) return <RowsSheet {...props} />
  return <RowsCard {...props} />
}

function RowsCard(props: RowsMenuProps): React.JSX.Element {
  const { onClose, anchor, align = 'end', minWidth, rows } = props
  const pick: Pick = (item) => {
    if (item.keepOpen !== true) onClose()
    item.onPress()
  }
  return (
    <AnchoredMenu
      visible
      onRequestClose={onClose}
      anchor={anchor}
      align={align}
      fit
      minWidth={minWidth}
      estimatedHeight={estimatedHeight(rows)}
    >
      <Rows {...props} onPick={pick} />
    </AnchoredMenu>
  )
}

function RowsSheet(props: RowsMenuProps): React.JSX.Element {
  const { onClose, label, subtitle, testID } = props
  const { colors } = useTheme()
  const { t } = useTranslation()
  const [leaving, setLeaving] = useState(false)
  /** What is left to do once the sheet is gone; null while it is not leaving. */
  const finish = useRef<(() => void) | null>(null)

  const settle = (): void => {
    const run = finish.current
    finish.current = null
    run?.()
  }
  // Taken off the screen before it was gone (its page closed, the window became wide): the pick still counts.
  const settleRef = useRef(settle)
  useEffect(() => () => settleRef.current(), [])

  const leave = (then?: () => void): void => {
    if (finish.current !== null) return
    const end = (): void => {
      onClose()
      then?.()
    }
    if (Platform.OS === 'web') {
      end()
      return
    }
    finish.current = end
    setLeaving(true)
  }
  const pick: Pick = (item) => {
    if (finish.current !== null) return
    if (item.keepOpen === true) {
      item.onPress()
      return
    }
    if (item.selected === undefined) {
      leave(item.onPress)
      return
    }
    leave()
    item.onPress()
  }
  const close = (): void => leave()

  return (
    <PickerSheet
      visible={!leaving}
      title={label}
      subtitle={subtitle}
      focusDialog
      onClose={close}
      onClosed={settle}
      testID={testID === undefined ? 'rows-menu-sheet' : `${testID}-sheet`}
      headerRight={
        <PickerSheetButton label={t('v2.common.close')} onPress={close}>
          <X size={ICON.lg} color={colors.foreground} />
        </PickerSheetButton>
      }
    >
      <ScrollView
        testID={testID === undefined ? undefined : `${testID}-rows`}
        style={styles.scroll}
        contentContainerStyle={styles.sheetRows}
        alwaysBounceVertical={false}
      >
        <Rows {...props} onPick={pick} />
      </ScrollView>
    </PickerSheet>
  )
}

function Rows({ rows, label, multiple = false, onPick }: RowsMenuProps & { readonly onPick: Pick }): React.JSX.Element {
  const { colors, mode } = useTheme()
  const answers = rows.some((row) => !('heading' in row) && row.selected !== undefined)
  return (
    <View accessibilityRole={answers && !multiple ? 'radiogroup' : 'menu'} accessibilityLabel={label}>
      {rows.map((row) =>
        'heading' in row ? (
          <Text key={row.id} accessibilityRole="header" style={[styles.heading, { color: colors.foregroundMuted }]}>
            {row.heading}
          </Text>
        ) : (
          <MenuRow
            key={row.id}
            wrap
            label={row.label}
            icon={row.icon}
            description={row.description}
            destructive={row.destructive}
            disabled={row.disabled}
            {...(row.selected === undefined ? {} : { selected: row.selected, answer: multiple ? 'many' : 'one' })}
            trailing={row.trailing ?? (row.selected === true ? <Check size={ICON.md} color={accentInk(mode)} /> : undefined)}
            testID={row.testID}
            onPress={() => {
              hapticTap()
              onPick(row)
            }}
          />
        ),
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  // As tall as its rows, shorter when the sheet's cap says so. Grown (the default), native stretches the sheet to its cap.
  scroll: { flexGrow: 0, flexShrink: 1 },
  // No side padding: a row brings its own, and its content then starts where a filter sheet's does.
  sheetRows: { paddingBottom: SPACING.sm },
  heading: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium, paddingHorizontal: SPACING.xl, paddingTop: SPACING.md },
})
