/**
 * ShellBar — the shell's ONE top bar (planning#956, planning#964). One bar per screen, the same
 * height, colours and buttons everywhere: [app tile | ‹] Title … [actions]. A section root wears the
 * app tile (where no rail carries it), a pushed page wears Back; the title, Back and actions are
 * the screen's own (`ScreenHeader` / `useShellHeader` declare them, the frame hands them in), and
 * the bar names the app only where the screen declared nothing (a web app's strip). There is no
 * second toolbar row under it, and no bell: notifications are a standalone app.
 * `ShellTopBar` (the Viewer and native apps) and `ShellStrip` (web apps and plugins) both render
 * through it.
 */
import React, { memo, useMemo } from "react";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { hapticTap } from "../lib/haptics.js";
import { homeBarHeight, homeBarVariant } from "../navigation/bar-kind.js";
import { useTheme } from "../theme/theme-provider.js";
import { mediaScrim, RADIUS, SPACING, TYPOGRAPHY, type ColorTokens } from "../theme/tokens.js";
import {
  BAR_BADGE_MIN_WIDTH,
  BAR_CHIP_FONT,
  BAR_CHIP_HEIGHT,
  BAR_CHIP_ICON,
  BAR_HIT,
  BAR_ICON,
  inlineActionCount,
} from "./bar-fit.js";
import { GlassActionBar } from "../components/ui/GlassActionBar.js";
import { useHeaderOverflowMenu } from "../components/ui/HeaderOverflowMenu.js";
import { BarTitle } from "./BarTitle.js";
import type { ShellActionDecl } from "./shell-frame-types.js";

const HIT = BAR_HIT;
/** The dot a narrowed control carries on its closed button. */
const BADGE_SIZE = 8;

/** A 32 pt chip reaches the 44 pt floor: 6 above and below, and what a narrow badge lacks aside. */
const CHIP_HIT_SLOP = { top: (BAR_HIT - BAR_CHIP_HEIGHT) / 2, bottom: (BAR_HIT - BAR_CHIP_HEIGHT) / 2, left: SPACING.sm, right: SPACING.sm } as const;

/** One root action: the 40 px hit target, the icon, a tinted disc while its page is on screen. */
export const RootActionButton = memo(function RootActionButton({
  action,
  scrim = false,
}: {
  readonly action: ShellActionDecl;
  /** Over a picture (an overlay bar): the button wears the media scrim to stay legible. */
  readonly scrim?: boolean;
}): React.JSX.Element {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const active = action.active === true;
  const badgeChip = action.appearance === "badge" && action.caption !== undefined;
  const pill = !badgeChip && action.appearance === "pill" && action.caption !== undefined;
  const chip = badgeChip || pill;
  return (
    <Pressable
      testID={action.testID}
      onPress={() => {
        hapticTap();
        action.onPress();
      }}
      // A 32 pt chip keeps the 44 pt touch floor through its slop.
      hitSlop={chip ? CHIP_HIT_SLOP : 6}
      accessibilityRole="button"
      accessibilityLabel={action.label}
      disabled={action.disabled === true}
      accessibilityState={{ selected: active, disabled: action.disabled === true }}
      // Flattened: an `asChild` slot spreads the child's style, and an array becomes `{0:…,1:…}` (#919).
      style={StyleSheet.flatten([
        styles.hit,
        action.caption !== undefined && !chip && styles.hitCaptioned,
        pill && styles.pill,
        badgeChip && styles.badgeChip,
        chip && active && styles.chipActive,
        !chip && active && styles.hitActive,
        scrim && { backgroundColor: mediaScrim(colors), borderRadius: RADIUS.pill },
        action.disabled === true && styles.hitDisabled,
      ])}
    >
      {badgeChip ? null : (
        <action.icon
          size={pill ? BAR_CHIP_ICON : BAR_ICON}
          color={active ? colors.primary : colors.foregroundMuted}
        />
      )}
      {action.caption === undefined ? null : (
        <Text
          style={[styles.caption, chip && styles.chipCaption, active && styles.captionActive]}
          numberOfLines={1}
        >
          {action.caption}
        </Text>
      )}
      {action.badge === true ? (
        <View testID={action.badgeTestID} style={styles.badge} pointerEvents="none" />
      ) : null}
    </Pressable>
  );
});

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
  /** `bar`: the left actions share ONE glass pill (planning#1294). Absent = loose. */
  readonly leftActionsStyle?: "bar";
  /** The screen's actions, at the right. */
  readonly actions: readonly ShellActionDecl[];
  /**
   * Actions the screen already fitted behind `⋯` (`bar-fit.ts`). Absent = the bar fits `actions`
   * to the width itself, the rest go behind `⋯`.
   */
  readonly overflowActions?: readonly ShellActionDecl[];
  /** Non-button content after the actions (status badges). */
  readonly right?: React.ReactNode;
  /** `bar`: actions, `⋯` and `right` share ONE glass pill (the Cameras card's bar). Absent = loose. */
  readonly actionsStyle?: "bar";
  /** An app's own logo, between the leading controls and the title. */
  readonly logo?: React.ReactNode;
  /** Host API 9: the title is a button. */
  readonly onTitlePress?: () => void;
  /** Host API 9: a count after the title. */
  readonly titleBadge?: number | null;
  /** Menus the bar hosts. */
  readonly trailing?: React.ReactNode;
}

/** The back control's placement in a bar or toolbar: the chevron pulled to the left edge. */
export const BAR_BACK_STYLE = { marginLeft: -SPACING.sm } as const;

export const ShellBar = memo(function ShellBar({
  testID,
  railShown,
  leading,
  title,
  subtitle,
  leftActions = [],
  leftActionsStyle,
  actions,
  overflowActions,
  right,
  actionsStyle,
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
      {leftActionsStyle === "bar" && leftActions.length > 0 ? (
        <GlassActionBar
          testID={`${testID}-left-actions`}
          items={leftActions.map((a) => ({ ...a, onPress: () => { hapticTap(); a.onPress(); } }))}
        />
      ) : (
        leftActions.map((action) => (
          <View key={action.id} ref={action.anchorRef} collapsable={false}>
            <RootActionButton action={action} />
          </View>
        ))
      )}
      {logo}
      {hasTitle ? (
        <BarTitle title={title} subtitle={subtitle} badge={titleBadge} onPress={onTitlePress} />
      ) : (
        <View style={styles.spacer} />
      )}
      {actionsStyle === "bar" && (shown.length > 0 || (right !== undefined && right !== null)) ? (
        <GlassActionBar testID={`${testID}-actions`} items={shown.map((a) => ({ ...a, onPress: () => { hapticTap(); a.onPress(); } }))} trailing={right} />
      ) : (
        <>
          {shown.map((action) => (
            <View key={action.id} ref={action.anchorRef} collapsable={false}>
              <RootActionButton action={action} />
            </View>
          ))}
          {right}
        </>
      )}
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
    hit: {
      width: HIT,
      height: HIT,
      alignItems: "center",
      justifyContent: "center",
    },
    hitDisabled: { opacity: 0.4 },
    // An action that carries a caption grows to its text; the height is the bar's 44.
    hitCaptioned: {
      width: "auto",
      minWidth: HIT,
      flexDirection: "row",
      gap: SPACING.sm,
      paddingHorizontal: SPACING.sm,
    },
    pill: {
      width: "auto",
      height: BAR_CHIP_HEIGHT,
      minWidth: BAR_CHIP_HEIGHT,
      flexDirection: "row",
      gap: SPACING.sm,
      paddingHorizontal: SPACING.md,
      borderRadius: RADIUS.pill,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    badgeChip: {
      width: "auto",
      height: BAR_CHIP_HEIGHT,
      minWidth: BAR_BADGE_MIN_WIDTH,
      paddingHorizontal: SPACING.md,
      borderRadius: RADIUS.md,
      borderWidth: 1,
      borderColor: colors.border,
    },
    chipActive: { borderColor: colors.primary },
    chipCaption: {
      fontSize: BAR_CHIP_FONT,
      fontWeight: TYPOGRAPHY.weight.bold,
      color: colors.foreground,
    },
    caption: {
      color: colors.foregroundMuted,
      fontSize: TYPOGRAPHY.size.sm,
      fontWeight: TYPOGRAPHY.weight.medium,
    },
    captionActive: { color: colors.primary },
    badge: {
      position: "absolute",
      top: SPACING.sm,
      right: SPACING.sm,
      width: BADGE_SIZE,
      height: BADGE_SIZE,
      borderRadius: RADIUS.pill,
      backgroundColor: colors.primary,
    },
    hitActive: { backgroundColor: colors.surface, borderRadius: RADIUS.lg },
    spacer: { flex: 1 },
  });
