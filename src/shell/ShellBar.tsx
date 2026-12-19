/**
 * ShellBar — the shell's ONE top bar (planning#956, planning#964). One bar per screen, the same
 * height, colours and buttons everywhere: [app tile | ‹] Title … [actions]. Back is a glass disc and the
 * actions ONE glass pill (`GlassActionBar`, planning#1302). A section root wears the
 * app tile (where no rail carries it), a pushed page wears Back; the title, Back and actions are
 * the screen's own (`ScreenHeader` / `useShellHeader` declare them, the frame hands them in), and
 * the bar names the app only where the screen declared nothing (a web app's strip). There is no
 * second toolbar row under it, and no bell: notifications are a standalone app.
 * `ShellTopBar` (the Viewer and native apps) and `ShellStrip` (web apps and plugins) both render
 * through it.
 */
import React, { memo, useMemo } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { homeBarHeight, homeBarVariant } from "../navigation/bar-kind.js";
import { useTheme } from "../theme/theme-provider.js";
import { GLASS_BAR_BADGES, SPACING, type ColorTokens } from "../theme/tokens.js";
import { inlineActionCount } from "./bar-fit.js";
import { GlassActionBar } from "../components/ui/GlassActionBar.js";
import { useHeaderOverflowMenu } from "../components/ui/HeaderOverflowMenu.js";
import { BarTitle } from "./BarTitle.js";
import type { ShellActionDecl } from "./shell-frame-types.js";

export interface ShellBarProps {
  readonly testID: string;
  /** The shell rail is drawn: the bar is the wide one and leaves the side inset to the rail. */
  readonly railShown: boolean;
  /** Leading controls, in order: the app tile (a root, where no rail carries it) or Back. */
  readonly leading?: React.ReactNode;
  /** The title; absent = title-less (a picture's bar holds no room for one). */
  readonly title?: string;
  /** A second, quieter line under the title. */
  readonly subtitle?: string;
  /** Actions right after Back (a picture's navigation / context). */
  readonly leftActions?: readonly ShellActionDecl[];
  /** `compact`: the left pill is 20% narrower (`GLASS_BAR_COMPACT`, planning#1374). */
  readonly leftSegment?: "compact";
  /** The screen's actions, at the right. */
  readonly actions: readonly ShellActionDecl[];
  /**
   * Actions the screen already fitted behind `⋯` (`bar-fit.ts`). Absent = the bar fits `actions`
   * to the width itself, the rest go behind `⋯`.
   */
  readonly overflowActions?: readonly ShellActionDecl[];
  /** Non-button content after the actions (status badges). */
  readonly right?: React.ReactNode;
  /** An app's own logo, between the leading controls and the title. */
  readonly logo?: React.ReactNode;
  /** Host API 9: the title is a button. */
  readonly onTitlePress?: () => void;
  /** Host API 9: a count after the title. */
  readonly titleBadge?: number | null;
  /** Menus the bar hosts. */
  readonly trailing?: React.ReactNode;
}

export const ShellBar = memo(function ShellBar({
  testID,
  railShown,
  leading,
  title,
  subtitle,
  leftActions = [],
  leftSegment,
  actions,
  overflowActions,
  right,
  logo,
  onTitlePress,
  titleBadge,
  trailing,
}: ShellBarProps): React.JSX.Element {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const fitted = overflowActions !== undefined;
  const inlineCount = inlineActionCount({
    width,
    actions: actions.length,
    hasBack: leading !== undefined && leading !== null,
    hasLeft: leftActions.length,
  });
  const inline = fitted ? actions : actions.slice(0, inlineCount);
  const moved = fitted ? overflowActions : actions.slice(inlineCount);
  const overflow = useHeaderOverflowMenu(
    moved.map((a) => ({ id: a.id, icon: a.icon, label: a.label, onPress: a.onPress, disabled: a.disabled, testID: a.testID })),
    `${testID}-overflow`,
  );
  const shown = moved.length > 0 ? [...inline, overflow.action] : inline;
  const hasTitle = (title !== undefined && title !== "") || subtitle !== undefined;
  return (
    <View
      testID={testID}
      style={[
        styles.bar,
        leftSegment === "compact" ? { gap: GLASS_BAR_BADGES.gapBar } : null,
        {
          height: homeBarHeight(homeBarVariant({ railShown })) + insets.top,
          paddingTop: insets.top,
          // A notch in landscape sits at the side: keep the bar's content clear of it.
          paddingLeft: SPACING.lg + (railShown ? 0 : insets.left),
          paddingRight: SPACING.lg + insets.right,
        },
      ]}
    >
      {leading}
      {leftActions.length > 0 ? (
        <GlassActionBar testID={`${testID}-left-actions`} items={leftActions} segment={leftSegment ?? "default"} />
      ) : null}
      {logo}
      {hasTitle ? (
        <BarTitle title={title} subtitle={subtitle} badge={titleBadge} onPress={onTitlePress} />
      ) : (
        <View style={styles.spacer} />
      )}
      {shown.length > 0 || (right !== undefined && right !== null) ? (
        <GlassActionBar testID={`${testID}-actions`} items={shown} trailing={right} trailingInset={leftSegment === "compact" ? GLASS_BAR_BADGES.inset : undefined} />
      ) : null}
      {moved.length > 0 ? overflow.menu : null}
      {trailing}
    </View>
  );
});

const createStyles = (colors: ColorTokens) =>
  StyleSheet.create({
    bar: {
      flexDirection: "row",
      alignItems: "center",
      gap: SPACING.md,
      backgroundColor: colors.background,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    spacer: { flex: 1 },
  });
