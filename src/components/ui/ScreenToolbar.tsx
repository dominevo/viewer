/**
 * ScreenToolbar — a section's toolbar drawn as a ROW at the top of the content, for the places
 * where the shell draws no bar of its own (a modal, a route the frame does not cover; planning#964).
 * Under the shell bar a screen never draws this: `ScreenHeader` / `useShellHeader` write the title,
 * Back and actions into the one bar instead. Back within the app, the title (and a quieter line
 * under it), the actions and the ones that did not fit behind `⋯`, laid out exactly as the bar.
 */
import React, { useMemo } from 'react'
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native'

import { BAR_BACK_HIT, inlineActionCount } from '../../shell/bar-fit.js'
import { BAR_BACK_STYLE, RootActionButton } from '../../shell/ShellBar.js'
import { ShellBackButton } from '../../shell/ShellBackButton.js'
import type { ShellActionDecl } from '../../shell/shell-frame-types.js'
import { useScreenTopInset } from '../../navigation/shell-top-inset.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY, type ColorTokens } from '../../theme/tokens.js'
import { useHeaderOverflowMenu } from './HeaderOverflowMenu.js'

export const SCREEN_TOOLBAR_TEST_ID = 'screen-toolbar'
export const TOOLBAR_BACK_TEST_ID = 'toolbar-back'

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
  /** Host API 6: an app's own logo, between Back and the title. */
  readonly logo?: React.ReactNode
}

export function ScreenToolbar({
  title,
  subtitle,
  onBack,
  actions = [],
  overflowActions,
  right,
  leftActions = [],
  logo,
}: ScreenToolbarProps): React.JSX.Element {
  const { colors } = useTheme()
  const styles = useMemo(() => createStyles(colors), [colors])
  const { width } = useWindowDimensions()
  // Under the shell bar the inset is spent already; a row drawn where no bar is spends it itself.
  const topInset = useScreenTopInset()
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
    <View testID={SCREEN_TOOLBAR_TEST_ID} style={[styles.bar, { paddingTop: topInset }]}>
      {onBack === undefined ? null : (
        <ShellBackButton testID={TOOLBAR_BACK_TEST_ID} onPress={onBack} style={BAR_BACK_STYLE} />
      )}
      {leftActions.map((a) => (
        <View key={a.id} ref={a.anchorRef} collapsable={false}>
          <RootActionButton action={a} />
        </View>
      ))}
      {logo}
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
