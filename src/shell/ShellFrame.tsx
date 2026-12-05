/**
 * ShellFrame — the chrome the shell draws around the app's screens (planning#915). The top bar (a root's, or an
 * inner screen's) and the bottom bar of the Viewer, or the web strip over a framed web app. The slot (the Stack and its overlays) is always the
 * same child of the same parent, so a bar appearing or leaving never remounts a route.
 */
import React, { useCallback, useEffect, useMemo } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { usePathname, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";

import { frameController } from "../apps/frame-controller.js";
import { ShellStrip } from "../apps/ShellStrip.js";
import { useAppStore } from "../apps/app-store.js";
import { useActiveWebApp, useShellRailShown } from "../apps/use-shell.js";
import { useWebStripStore } from "../apps/web-strip-store.js";
import { usePluginChrome } from "../plugins/plugin-chrome.js";
import { TopInsetSpentContext } from "../navigation/shell-top-inset.js";
import { isItemActive, routeItems } from "../navigation/nav-items.js";
import { useToolbarBack } from "./use-toolbar-back.js";
import { ScreenToolbar } from "../components/ui/ScreenToolbar.js";
import { headerFor, useShellHeaderStore } from "./shell-header-store.js";
import { ShellBottomBar } from "./ShellBottomBar.js";
import { ShellTopBar } from "./ShellTopBar.js";
import { isMediaPath, viewerFrameBars, viewerRootActions } from "./viewer-app.js";

export interface ShellFrameProps {
  /** The slot: the navigator, always the same child of the same parent. */
  readonly children: React.ReactNode;
  /** Layers over the whole content box, the top bar included (player, sheets, connection state). */
  readonly overlays?: React.ReactNode;
}

export function ShellFrame({ children, overlays }: ShellFrameProps): React.JSX.Element {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useTranslation();
  // The index route lands on the Cameras tab.
  const path = pathname === "/" ? "/cameras" : pathname;
  const webApp = useActiveWebApp();
  const railShown = useShellRailShown();
  const webStrip = useWebStripStore();
  // The user's own fullscreen (a camera turned to landscape, the grid wall) is the only thing
  // that takes the bar away; no screen can hide or retitle it (planning#956).
  const immersive = useAppStore((s) => s.immersiveOwners.length > 0);
  const bars = viewerFrameBars(path, {
    active: webApp === null ? "viewer" : "web",
    immersive: webApp === null && immersive,
  });
  // The bell is the Viewer's own root action; the media surface's roots declare theirs.
  const inMedia = isMediaPath(path);
  const rootActions = useMemo(
    () =>
      inMedia
        ? []
        : viewerRootActions({
            label: t("nav.notifications"),
            pathname,
            open: (href) => router.navigate(href),
          }),
    [t, router, pathname, inMedia],
  );
  // The shell's bar is constant: it is drawn on every route the frame covers (roots and inner
  // screens alike) and by every web app, whatever a screen declares (planning#956).
  const showTop = bars.top === "root" || bars.top === "inner";
  const showBottom = bars.bottom && showTop;
  // A web app wears the same bar as its strip, and no bottom bar. A plugin that asked for the
  // whole window (a user's fullscreen) draws none.
  const pluginChrome = usePluginChrome();
  const showWeb = bars.top === "web" && webApp !== null && pluginChrome.kind !== "none";
  const insetSpent = showTop || showWeb;
  // Transitional: screens not yet moved to their own `ScreenToolbar` still declare a header;
  // the frame draws it as that toolbar under the bar (`no-screen-drawn-header.spec.ts` lists them).
  const declared = useShellHeaderStore((s) => headerFor(s.owners, webApp !== null));
  const declaredToolbar = showTop || showWeb ? declared : null;
  const setToolbarHeight = useShellHeaderStore((s) => s.setToolbarHeight);
  const onToolbarLayout = useCallback((e: LayoutChangeEvent) => setToolbarHeight(e.nativeEvent.layout.height), [setToolbarHeight]);
  const noToolbar = declaredToolbar === null;
  useEffect(() => {
    if (noToolbar) setToolbarHeight(0);
  }, [noToolbar, setToolbarHeight]);
  const toolbarBack = useToolbarBack(declaredToolbar?.back);
  // A root with no declared title wears its tab's name.
  const section = routeItems.find((tab) => isItemActive(path, tab.segment));
  const declaredTitle =
    declaredToolbar?.title ?? (bars.top === "root" && section !== undefined ? t(`nav.${section.key}`) : undefined);
  return (
    <>
      <View style={styles.frame}>
        {showTop ? <ShellTopBar rootActions={rootActions} /> : null}
        {showWeb ? (
          <ShellStrip
            title={webApp.title}
            railShown={railShown}
            back={!webApp.plugin}
            onReload={webStrip.reloadable ? () => void frameController.reload() : undefined}
          />
        ) : null}
        {declaredToolbar === null ? null : (
          <View onLayout={onToolbarLayout}>
          <ScreenToolbar
            title={declaredTitle}
            subtitle={declaredToolbar.subtitle}
            onBack={toolbarBack}
            leftActions={declaredToolbar.leftActions}
            actions={declaredToolbar.actions}
            overflowActions={declaredToolbar.overflowActions}
            right={declaredToolbar.right}
          />
          </View>
        )}
        <TopInsetSpentContext.Provider value={insetSpent}>
          <View style={styles.slot}>{children}</View>
        </TopInsetSpentContext.Provider>
        <ShellBottomBar pathname={pathname} visible={showBottom} />
      </View>
      {/* AFTER the frame, so paint order puts them over the bar as before. */}
      {overlays}
    </>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, minWidth: 0, minHeight: 0 },
  slot: { flex: 1, minWidth: 0, minHeight: 0 },
});
