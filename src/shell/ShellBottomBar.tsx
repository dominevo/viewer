/**
 * ShellBottomBar — the Viewer's floating bottom bar, drawn by the shell frame (planning#915,
 * step 4). The same `BottomNavBar` as before, in the same place; what changed is who owns it.
 * A press goes through the frame's `tabPress` model: nothing at the entry's root, back to its
 * root from deeper inside it, otherwise a switch — through the tab navigator's own switch
 * while a tab root is on screen (per-tab state kept), through `dismissTo` from anywhere else.
 */
import React, { useCallback } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BottomNavBar } from "../navigation/BottomNavBar.js";
import { barKindForPath } from "../navigation/bar-kind.js";
import type { NavItem } from "../navigation/nav-items.js";
import { isItemRoot, tabPress } from "./shell-frame-model.js";
import { useTabSwitchStore, type TabSwitcher } from "./tab-switch-store.js";
import { viewerApp } from "./viewer-app.js";

export interface TabPressDeps {
  readonly pathname: string;
  readonly switcher: TabSwitcher | null;
  readonly dismissTo: (href: NavItem["href"]) => void;
}

/** Executes what pressing bar entry `item` means from `deps.pathname`. */
export function pressBarItem(
  item: Pick<NavItem, "name" | "href">,
  deps: TabPressDeps,
): void {
  const intent = tabPress(viewerApp, deps.pathname, item.name);
  if (intent === "noop") return;
  if (intent === "popToRoot") {
    deps.dismissTo(item.href);
    return;
  }
  if (deps.switcher !== null && isItemRoot(viewerApp, deps.pathname)) {
    deps.switcher(item.name);
    return;
  }
  deps.dismissTo(item.href);
}

export interface ShellBottomBarProps {
  readonly pathname: string;
}

export function ShellBottomBar({
  pathname,
}: ShellBottomBarProps): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const switcher = useTabSwitchStore((s) => s.switcher);
  // The index route is the Cameras tab.
  const path = pathname === "/" ? "/cameras" : pathname;
  const onItemPress = useCallback(
    (item: NavItem): void =>
      pressBarItem(item, {
        pathname: path,
        switcher,
        dismissTo: (href) => router.dismissTo(href),
      }),
    [path, switcher, router],
  );
  return (
    <View style={styles.floatingBar} pointerEvents="box-none">
      <BottomNavBar
        pathname={pathname}
        insetBottom={insets.bottom}
        wrapperNavigates
        onItemPress={onItemPress}
        chrome={barKindForPath(pathname) === "home" ? "nav" : "full"}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  floatingBar: { position: "absolute", left: 0, right: 0, bottom: 0 },
});
