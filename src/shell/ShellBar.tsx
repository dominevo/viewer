/**
 * ShellBar — the shell's ONE top bar (planning#956). It is constant: the same height, colours and
 * buttons in every app and on every screen, showing the CURRENT APP's name at the left after the
 * avatar and the shell's own buttons (the bell, a web app's reload) at the right. No screen and no
 * app retitles it, hides it or draws over it: a section's title, back and actions live in the
 * page's own `ScreenToolbar`. `ShellTopBar` (the Viewer and native apps) and `ShellStrip` (web
 * apps and plugins) both render through it.
 */
import React, { memo, useMemo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { hapticTap } from "../lib/haptics.js";
import { homeBarHeight, homeBarVariant } from "../navigation/bar-kind.js";
import { useTheme } from "../theme/theme-provider.js";
import { mediaScrim, RADIUS, SPACING, TYPOGRAPHY, type ColorTokens } from "../theme/tokens.js";
import { BAR_HIT } from "./bar-fit.js";
import type { ShellActionDecl } from "./shell-frame-types.js";

const HIT = BAR_HIT;
const ICON_SIZE = 22;
/** The dot a narrowed control carries on its closed button. */
const BADGE_SIZE = 8;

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
  return (
    <Pressable
      testID={action.testID}
      onPress={() => {
        hapticTap();
        action.onPress();
      }}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={action.label}
      disabled={action.disabled === true}
      accessibilityState={{ selected: active, disabled: action.disabled === true }}
      // Flattened: an `asChild` slot spreads the child's style, and an array becomes `{0:…,1:…}` (#919).
      style={StyleSheet.flatten([
        styles.hit,
        action.caption !== undefined && styles.hitCaptioned,
        active && styles.hitActive,
        scrim && { backgroundColor: mediaScrim(colors), borderRadius: RADIUS.pill },
        action.disabled === true && styles.hitDisabled,
      ])}
    >
      <action.icon
        size={ICON_SIZE}
        color={active ? colors.primary : colors.foregroundMuted}
      />
      {action.caption === undefined ? null : (
        <Text
          style={[styles.caption, active && styles.captionActive]}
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
  /** Leading shell controls, in order: the avatar (where no rail carries it), the web app's ‹. */
  readonly leading?: React.ReactNode;
  /** The current app's name: the one title the shell bar ever shows. */
  readonly appName: string;
  /** The shell's own buttons at the right: the bell, the web app's reload. */
  readonly actions: readonly ShellActionDecl[];
  /** Menus the bar hosts. */
  readonly trailing?: React.ReactNode;
}

/** The back control's placement in a bar or toolbar: the chevron pulled to the left edge. */
export const BAR_BACK_STYLE = { marginLeft: -SPACING.sm } as const;

export const ShellBar = memo(function ShellBar({
  testID,
  railShown,
  leading,
  appName,
  actions,
  trailing,
}: ShellBarProps): React.JSX.Element {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors), [colors]);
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
      <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
        {appName}
      </Text>
      {actions.map((action) => (
        <View key={action.id} ref={action.anchorRef} collapsable={false}>
          <RootActionButton action={action} />
        </View>
      ))}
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
    // An action that carries a caption grows to its text; the height is the same 40.
    hitCaptioned: {
      width: "auto",
      minWidth: HIT,
      flexDirection: "row",
      gap: SPACING.sm,
      paddingHorizontal: SPACING.sm,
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
    title: {
      flex: 1,
      minWidth: 0,
      color: colors.foreground,
      fontSize: TYPOGRAPHY.size.lg,
      fontWeight: TYPOGRAPHY.weight.bold,
    },
  });
