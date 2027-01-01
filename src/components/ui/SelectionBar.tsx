/**
 * SelectionBar — what can be done with the chosen items: one to four actions on a panel that floats over the page's lower
 * edge, above the section bar when there is one (host API 33). It wraps the page, so it can reserve its own room: every
 * scroller inside that reads the bottom inset (`KitScreenScroll`, `DataList`, `useBottomNavInset`) ends above the panel.
 * The page stays mounted while `visible` changes, so a list keeps its place. What `AppSections.persistent` draws is above the
 * page and this bar and is not counted: the app hides or lifts it while choosing. `look="soft"` (host API 40) draws each
 * action as an icon over its word, with no box of its own, for what is done to the one chosen thing.
 */
import React, { useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { BottomNavInsetProvider, useBottomNavInset } from '../../navigation/bottom-nav-inset.js'
import { BOTTOM_NAV_MAX_WIDTH, BOTTOM_NAV_SIDE_MARGIN } from '../../navigation/bottom-nav-metrics.js'
import { kitIconFor } from '../../plugins/kit-shell.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { ActionButton } from './ActionButton.js'
import { SELECTION_BAR_MIN_HEIGHT, checkSelectionActions, selectionBarPlace } from './selection-bar-model.js'

export interface SelectionBarAction {
  readonly id: string
  /** Already translated; says what it does, with the count when there is one. */
  readonly label: string
  /** A `KitIconName`. */
  readonly icon: string
  readonly onPress: () => void
  readonly disabled?: boolean
  readonly destructive?: boolean
  /** Running: a spinner in place of the glyph, no second press. */
  readonly busy?: boolean
}

export interface SelectionBarProps {
  /** Up to 4: none draws no bar, one is a full-width button, two to four are equal tiles. A fifth is refused in development, dropped in production. */
  readonly actions: readonly SelectionBarAction[]
  /** One line under the actions (what is not touched, how far a running action is). */
  readonly note?: string
  /** Default true. Without actions there is no bar either. */
  readonly visible?: boolean
  /** `soft`: an icon over each word, no boxes inside the panel, and no button as wide as the bar for a single action. Default `boxed`. */
  readonly look?: SelectionBarLook
  /** The page the bar floats over. */
  readonly children: React.ReactNode
  readonly testID?: string
}

export type SelectionBarLook = 'boxed' | 'soft'

const SOFT_GLYPH = 20
/** The height of a soft action: a finger lands on it. */
const SOFT_ENTRY = 56

interface SoftActionProps {
  readonly action: SelectionBarAction
  readonly testID?: string
}

/** An action of the soft look: the glyph over its word. */
function SoftAction({ action, testID }: SoftActionProps): React.JSX.Element {
  const { colors } = useTheme()
  const busy = action.busy === true
  const disabled = action.disabled === true
  const inert = disabled || busy
  const ink = disabled ? colors.foregroundDisabled : action.destructive === true ? colors.danger : colors.foreground
  const Glyph = kitIconFor(action.icon)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={action.label}
      accessibilityState={busy ? { disabled: inert, busy } : { disabled }}
      aria-disabled={inert}
      {...(busy ? { 'aria-busy': true } : {})}
      {...(testID === undefined ? {} : { testID })}
      disabled={inert}
      onPress={action.onPress}
      style={styles.soft}
    >
      {busy ? <ActivityIndicator size="small" color={ink} /> : <Glyph size={SOFT_GLYPH} color={ink} />}
      <Text numberOfLines={1} style={[styles.softLabel, { color: ink }]}>
        {action.label}
      </Text>
    </Pressable>
  )
}

const isDev = (): boolean => typeof __DEV__ !== 'undefined' && __DEV__

export function SelectionBar({ actions, note, visible = true, look = 'boxed', children, testID }: SelectionBarProps): React.JSX.Element {
  const { colors } = useTheme()
  const { width: windowWidth } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const navInset = useBottomNavInset()
  const [height, setHeight] = useState(SELECTION_BAR_MIN_HEIGHT)
  const place = selectionBarPlace({ navInset, safeBottom: insets.bottom, height, windowWidth })
  const shown = visible ? checkSelectionActions(actions, isDev()) : []
  const drawn = shown.length > 0
  const soft = look === 'soft'
  return (
    <View style={styles.root}>
      <BottomNavInsetProvider inset={drawn ? place.reserved : navInset}>{children}</BottomNavInsetProvider>
      {drawn ? (
        <View pointerEvents="box-none" style={[styles.place, { bottom: place.bottom }, place.wide ? styles.placeWide : null]}>
          <View
            testID={testID}
            accessibilityRole="toolbar"
            onLayout={(e) => setHeight(Math.max(SELECTION_BAR_MIN_HEIGHT, e.nativeEvent.layout.height))}
            style={[styles.panel, soft ? styles.panelSoft : null, { backgroundColor: colors.backgroundElevated, borderColor: colors.border }]}
          >
            <View style={soft ? styles.actionsSoft : styles.actions}>
              {shown.map((action) => soft ? (
                <SoftAction key={action.id} action={action} {...(testID === undefined ? {} : { testID: `${testID}-${action.id}` })} />
              ) : (
                <ActionButton
                  key={action.id}
                  {...(testID === undefined ? {} : { testID: `${testID}-${action.id}` })}
                  label={action.label}
                  icon={kitIconFor(action.icon)}
                  onPress={action.onPress}
                  disabled={action.disabled === true}
                  danger={action.destructive === true}
                  busy={action.busy === true}
                  inline={shown.length === 1}
                  style={shown.length === 1 ? undefined : styles.tile}
                />
              ))}
            </View>
            {note === undefined || note === '' ? null : (
              <Text accessibilityLiveRegion="polite" style={[styles.note, { color: colors.foregroundMuted }]}>
                {note}
              </Text>
            )}
          </View>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  place: { position: 'absolute', left: BOTTOM_NAV_SIDE_MARGIN, right: BOTTOM_NAV_SIDE_MARGIN, alignItems: 'center' },
  placeWide: { left: SPACING['2xl'], right: SPACING['2xl'], alignItems: 'flex-end' },
  panel: { width: '100%', maxWidth: BOTTOM_NAV_MAX_WIDTH, borderWidth: 1, borderRadius: RADIUS.xl, padding: SPACING.lg, gap: SPACING.md },
  panelSoft: { borderWidth: 0, padding: SPACING.sm },
  actions: { flexDirection: 'row', gap: SPACING.md },
  actionsSoft: { flexDirection: 'row' },
  soft: { flex: 1, minWidth: 0, minHeight: SOFT_ENTRY, alignItems: 'center', justifyContent: 'center', gap: SPACING.xs },
  softLabel: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
  // The glyphs stay on one line when only some of the labels take two.
  tile: { justifyContent: 'flex-start' },
  note: { fontSize: TYPOGRAPHY.size.sm, textAlign: 'center' },
})
