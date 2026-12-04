/**
 * ShellFrame — the chrome the shell draws around the app's screens (planning#915). Step 3:
 * the top bar of the Viewer's tab roots. The slot (the Stack and its overlays) is always the
 * same child of the same parent, so a bar appearing or leaving never remounts a route.
 */
import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { usePathname, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";

import { TopInsetSpentContext } from "../navigation/shell-top-inset.js";
import { frameBars } from "./shell-frame-model.js";
import { ShellTopBar } from "./ShellTopBar.js";
import { viewerApp, viewerRootActions } from "./viewer-app.js";

export interface ShellFrameProps {
  readonly children: React.ReactNode;
}

export function ShellFrame({ children }: ShellFrameProps): React.JSX.Element {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useTranslation();
  // The index route lands on the Cameras tab.
  const path = pathname === "/" ? "/cameras" : pathname;
  const bars = frameBars({
    pathname: path,
    nav: viewerApp,
    active: "viewer",
    immersive: false,
    keyboardOpen: false,
  });
  const rootActions = useMemo(
    () =>
      viewerRootActions({
        label: t("nav.notifications"),
        open: (href) => router.navigate(href),
      }),
    [t, router],
  );
  const showTop = bars.top === "root";
  return (
    <View style={styles.frame}>
      {showTop ? (
        <ShellTopBar pathname={pathname} rootActions={rootActions} />
      ) : null}
      <TopInsetSpentContext.Provider value={showTop}>
        <View style={styles.slot}>{children}</View>
      </TopInsetSpentContext.Provider>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, minWidth: 0, minHeight: 0 },
  slot: { flex: 1, minWidth: 0, minHeight: 0 },
});
