/**
 * ShellTopBar — the frame's top bar of the Viewer's tab roots (Cameras, Library, Grids,
 * Notifications, Settings), planning#915. It is the bar the list pages have always worn
 * (planning#866, #691), drawn by the frame instead of by the tab navigator:
 *
 *   - `phone` (48 px, no shell rail): the user's avatar (opens the one shell sheet, and wears the
 *     Activity centre's state) at the left, the tab's title centred, the app's root actions
 *     (the bell) at the right.
 *   - `wide` (56 px, beside the shell rail, which carries the avatar and the Activity button):
 *     the section title at the left, then the root actions.
 *
 * An inner screen wears the same solid bar in its inner form: ‹ (the chevron, no text), the title the screen
 * declared (`useShellHeader`), then its actions — no avatar, no ☰, no bell (the bell is the
 * Viewer's root action). The frame decides what Back does.
 *
 * It spends the top safe-area inset once; the screens below read `useScreenTopInset()` and
 * spend none (`TopInsetSpentContext`, provided by `ShellFrame`).
 */
import React, { memo, useMemo } from "react";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ShellAvatarButton } from "../apps/ShellAvatarButton.js";
import { useHeaderOverflowMenu } from "../components/ui/HeaderOverflowMenu.js";
import { useShellRailShown } from "../apps/use-shell.js";
import { hapticTap } from "../lib/haptics.js";
import { homeBarHeight, homeBarVariant } from "../navigation/bar-kind.js";
import { isItemActive, routeItems } from "../navigation/nav-items.js";
import { useTheme } from "../theme/theme-provider.js";
import {
  mediaScrim,
  RADIUS,
  SPACING,
  TYPOGRAPHY,
  type ColorTokens,
} from "../theme/tokens.js";
import { BAR_HIT } from "./bar-fit.js";
import { ShellBackButton } from "./ShellBackButton.js";
import type { ShellActionDecl } from "./shell-frame-types.js";
import { topHeader, useShellHeaderStore } from "./shell-header-store.js";

export const SHELL_TOP_BAR_TEST_ID = "shell-top-bar";
export const SHELL_BACK_TEST_ID = "shell-back";

const HIT = BAR_HIT;
const ICON_SIZE = 22;
/** The dot a narrowed control carries on its closed button. */
const BADGE_SIZE = 8;
/**
 * On the phone the title is centred on the bar, so the buttons at the right must leave it room:
 * past this many page actions the extras move into one `⋯` menu (the page's first action stays
 * in the bar). The bell is always the last button.
 */
const PHONE_INLINE_ACTIONS = 2;

/** The page actions a root bar draws inline, and the ones that go behind `⋯`. */
export function splitRootActions(
  actions: readonly ShellActionDecl[],
  limit: number | null,
): { readonly inline: readonly ShellActionDecl[]; readonly overflow: readonly ShellActionDecl[] } {
  if (limit === null || actions.length <= limit) return { inline: actions, overflow: [] };
  return { inline: actions.slice(0, limit - 1), overflow: actions.slice(limit - 1) };
}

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

export interface ShellTopBarProps {
  /** Current route path, for the title and the active root action. */
  readonly pathname: string;
  /** The app's root actions (the Viewer's bell), already bound to the router. */
  readonly rootActions: readonly ShellActionDecl[];
  /**
   * The inner form: present on an inner screen. `onBack` is what Back does, `null` when the
   * screen declared no Back. Absent = the root form.
   */
  readonly inner?: { readonly onBack: (() => void) | null };
  /** The declared overlay form: transparent, no hairline, buttons on a scrim (inner form only). */
  readonly overlay?: boolean;
}

export const ShellTopBar = memo(function ShellTopBar({
  pathname,
  rootActions,
  inner,
  overlay = false,
}: ShellTopBarProps): React.JSX.Element {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const railShown = useShellRailShown();
  const declared = useShellHeaderStore((s) => topHeader(s.owners));
  const styles = useMemo(() => createStyles(colors), [colors]);
  const variant = homeBarVariant({ railShown });
  // `/` is the app's index and lands on the Cameras tab; it has no segment of its own.
  const section = routeItems.find((tab) =>
    isItemActive(pathname === "/" ? "/cameras" : pathname, tab.segment),
  );
  const title =
    declared?.title ??
    (section === undefined || inner !== undefined ? "" : t(`nav.${section.key}`));
  const { width: windowWidth } = useWindowDimensions();
  // A root shows the focused page's declared actions, then the app's root actions (the bell
  // stays last); an inner screen shows only what it declared.
  const pageActions = declared?.actions ?? [];
  const { inline, overflow: rootOverflow } = splitRootActions(
    pageActions,
    inner === undefined && variant === "phone" ? PHONE_INLINE_ACTIONS : null,
  );
  // An inner screen that found its bar too narrow hands the actions that did not fit
  // (`bar-fit.ts`); a root splits by count.
  const overflowActions = inner === undefined ? rootOverflow : (declared?.overflowActions ?? []);
  const overflow = useHeaderOverflowMenu(
    overflowActions.map((action) => ({
      id: action.id,
      icon: action.icon,
      label: action.label,
      onPress: action.onPress,
      disabled: action.disabled,
      testID: action.testID,
    })),
    "shell-top-bar-overflow",
  );
  const barActions: readonly ShellActionDecl[] =
    inner === undefined
      ? [
          ...inline,
          ...(overflowActions.length > 0 ? [overflow.action] : []),
          ...rootActions,
        ]
      : [...pageActions, ...(overflowActions.length > 0 ? [overflow.action] : [])];
  // Title-less: a screen that declared no title (a picture) holds no space for one, and its
  // controls sit close enough for a phone to carry them all.
  const titleless = declared?.title === undefined && !declared?.subtitle;
  const leftCluster = (declared?.leftActions ?? []).map((action) => (
    <View key={action.id} ref={action.anchorRef} collapsable={false}>
      <RootActionButton action={action} scrim={overlay} />
    </View>
  ));
  const cluster = barActions.map((action) => (
    <View key={action.id} ref={action.anchorRef} collapsable={false}>
      <RootActionButton action={action} scrim={overlay} />
    </View>
  ));
  // The centred title never runs under the buttons at its right (the widest side).
  const rightReserve =
    SPACING.lg + barActions.length * HIT + Math.max(0, barActions.length - 1) * SPACING.md;
  const centreTitleMaxWidth = Math.max(0, windowWidth - 2 * (rightReserve + SPACING.md));

  return (
    <View
      testID={SHELL_TOP_BAR_TEST_ID}
      style={[
        styles.bar,
        inner !== undefined && titleless && styles.barTight,
        overlay && styles.barOverlay,
        {
          height: homeBarHeight(variant) + insets.top,
          paddingTop: insets.top,
          // A notch in landscape sits at the side: keep the bar's content clear of it.
          paddingLeft: SPACING.lg + (railShown ? 0 : insets.left),
          paddingRight: SPACING.lg + insets.right,
        },
      ]}
    >
      {inner !== undefined ? (
        <>
          {inner.onBack === null ? null : (
            <ShellBackButton
              testID={SHELL_BACK_TEST_ID}
              onPress={() => inner.onBack?.()}
              style={[styles.back, overlay && { backgroundColor: mediaScrim(colors), borderRadius: RADIUS.pill }]}
            />
          )}
          {leftCluster}
          {titleless ? (
            <View style={styles.spacer} />
          ) : (
            <View style={styles.titleBlock}>
              <Text style={styles.innerTitle} numberOfLines={1} accessibilityRole="header">
                {title}
              </Text>
              {declared?.subtitle ? (
                <Text style={styles.subtitle} numberOfLines={1}>
                  {declared.subtitle}
                </Text>
              ) : null}
            </View>
          )}
          {cluster}
          {declared?.right}
        </>
      ) : variant === "wide" ? (
        <>
          <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
            {title}
          </Text>
          <View style={styles.spacer} />
          {cluster}
        </>
      ) : (
        <>
          <ShellAvatarButton kind="full" />
          <View style={[styles.centre, { top: insets.top }]} pointerEvents="none">
            <Text
              style={[styles.centreTitle, { maxWidth: centreTitleMaxWidth }]}
              numberOfLines={1}
              accessibilityRole="header"
            >
              {title}
            </Text>
          </View>
          <View style={styles.spacer} />
          {cluster}
        </>
      )}
      {overflowActions.length > 0 ? overflow.menu : null}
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
    barTight: { gap: SPACING.sm },
    // Floats over the page's picture: no fill, no hairline.
    barOverlay: { backgroundColor: "transparent", borderBottomWidth: 0 },
    hitActive: { backgroundColor: colors.surface, borderRadius: RADIUS.lg },
    spacer: { flex: 1 },
    // The chevron alone, in a 44 pt hit area; the label is for screen readers.
    back: { marginLeft: -SPACING.sm },
    titleBlock: { flex: 1, minWidth: 0 },
    innerTitle: {
      color: colors.foreground,
      fontSize: TYPOGRAPHY.size.lg,
      fontWeight: TYPOGRAPHY.weight.bold,
    },
    subtitle: {
      color: colors.foregroundSubtle,
      fontSize: TYPOGRAPHY.size.sm,
    },
    // The tab's title, centred on the BAR, not on the room left between the buttons.
    centre: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      alignItems: "center",
      justifyContent: "center",
    },
    centreTitle: {
      maxWidth: "50%",
      color: colors.foreground,
      fontSize: TYPOGRAPHY.size.lg,
      fontWeight: TYPOGRAPHY.weight.bold,
    },
    title: {
      color: colors.foreground,
      fontSize: TYPOGRAPHY.size.lg,
      fontWeight: TYPOGRAPHY.weight.bold,
      marginRight: SPACING.lg,
    },
  });
