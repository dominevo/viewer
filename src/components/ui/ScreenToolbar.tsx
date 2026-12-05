/**
 * ScreenToolbar — a section's own toolbar, drawn at the top of an app's content (planning#956).
 * The shell's top bar is constant and names the app; THIS is where a screen puts what is its own:
 * Back within the app, the section's title (and a quieter line under it), the section's actions
 * and the actions that did not fit behind `⋯`. One component for the Viewer's native screens and
 * for plugin apps (exported through the viewer kit), so the toolbar looks the same everywhere:
 * left-aligned, one height, one set of buttons.
 *
 * It sits ABOVE the scrolling content (a sibling of the list, not a row of it), so it is sticky
 * by construction; it spends no top inset — the shell bar already did.
 */
import React, { useMemo } from 'react'
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native'

import { BAR_BACK_HIT, BAR_HIT } from '../../shell/bar-fit.js'
import { BAR_BACK_STYLE, RootActionButton } from '../../shell/ShellBar.js'
import { ShellBackButton } from '../../shell/ShellBackButton.js'
import type { ShellActionDecl } from '../../shell/shell-frame-types.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY, type ColorTokens } from '../../theme/tokens.js'
import { useHeaderOverflowMenu } from './HeaderOverflowMenu.js'

export const SCREEN_TOOLBAR_TEST_ID = 'screen-toolbar'
export const TOOLBAR_BACK_TEST_ID = 'toolbar-back'
/** The title keeps at least this much room before an action moves behind `⋯`. */
const TITLE_MIN_WIDTH = 96

export interface ScreenToolbarProps {
  readonly title?: string
  /** A second, quieter line under the title (a count, a camera name, the network's channel). */
  readonly subtitle?: string
  /** What Back does; absent = no Back (a section root). */
  readonly onBack?: () => void
  /** Actions after the title; the ones that do not fit the width go behind `⋯`. */
  readonly actions?: readonly ShellActionDecl[]
  /**
   * Actions the caller already fitted behind `⋯` (a bar with priorities and captions measures
   * its own room, `shell/bar-fit.ts`). When given, `actions` are all drawn inline.
   */
  readonly overflowActions?: readonly ShellActionDecl[]
  /** Non-button content after the actions (a text label, a status). */
  readonly right?: React.ReactNode
  /** Actions right after Back (a picture's navigation / context). */
  readonly leftActions?: readonly ShellActionDecl[]
}

/** How many of `actions` stay in a row `width` wide; the rest are the `⋯` menu's. */
export function inlineActionCount(input: {
  readonly width: number
  readonly actions: number
  readonly hasBack: boolean
  readonly hasLeft: number
}): number {
  const room =
    input.width -
    2 * SPACING.lg -
    (input.hasBack ? BAR_BACK_HIT : 0) -
    input.hasLeft * (BAR_HIT + SPACING.md) -
    TITLE_MIN_WIDTH
  const fit = Math.max(1, Math.floor((room + SPACING.md) / (BAR_HIT + SPACING.md)))
  return input.actions <= fit ? input.actions : Math.max(0, fit - 1)
}

export function ScreenToolbar({
  title,
  subtitle,
  onBack,
  actions = [],
  overflowActions,
  right,
  leftActions = [],
}: ScreenToolbarProps): React.JSX.Element {
  const { colors } = useTheme()
  const styles = useMemo(() => createStyles(colors), [colors])
  const { width } = useWindowDimensions()
  const inlineCount = inlineActionCount({
    width,
    actions: actions.length,
    hasBack: onBack !== undefined,
    hasLeft: leftActions.length,
  })
  const fitted = overflowActions !== undefined
  const inline = fitted ? actions : actions.slice(0, inlineCount)
  const moved = fitted ? overflowActions : actions.slice(inlineCount)
  const overflow = useHeaderOverflowMenu(
    moved.map((a) => ({ id: a.id, icon: a.icon, label: a.label, onPress: a.onPress, disabled: a.disabled, testID: a.testID })),
    'screen-toolbar-overflow',
  )
  const shown = moved.length > 0 ? [...inline, overflow.action] : inline
  const hasTitle = (title !== undefined && title !== '') || subtitle !== undefined
  return (
    <View testID={SCREEN_TOOLBAR_TEST_ID} style={styles.bar}>
      {onBack === undefined ? null : (
        <ShellBackButton testID={TOOLBAR_BACK_TEST_ID} onPress={onBack} style={BAR_BACK_STYLE} />
      )}
      {leftActions.map((a) => (
        <View key={a.id} ref={a.anchorRef} collapsable={false}>
          <RootActionButton action={a} />
        </View>
      ))}
      {hasTitle ? (
        <View style={styles.titleBlock}>
          <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
            {title}
          </Text>
          {subtitle ? (
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      ) : (
        <View style={styles.spacer} />
      )}
      {shown.map((a) => (
        <View key={a.id} ref={a.anchorRef} collapsable={false}>
          <RootActionButton action={a} />
        </View>
      ))}
      {right}
      {moved.length > 0 ? overflow.menu : null}
    </View>
  )
}

const createStyles = (colors: ColorTokens) =>
  StyleSheet.create({
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: SPACING.md,
      minHeight: BAR_BACK_HIT + SPACING.sm,
      paddingHorizontal: SPACING.lg,
      backgroundColor: colors.background,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    spacer: { flex: 1 },
    titleBlock: { flex: 1, minWidth: 0 },
    title: {
      color: colors.foreground,
      fontSize: TYPOGRAPHY.size.lg,
      fontWeight: TYPOGRAPHY.weight.bold,
    },
    subtitle: { color: colors.foregroundSubtle, fontSize: TYPOGRAPHY.size.sm },
  })
