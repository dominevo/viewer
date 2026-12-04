/**
 * ShellFrame — the chrome the shell draws around the app's screens (planning#915). The top bar (a root's, or an
 * inner screen's) and the bottom bar of the Viewer, or the web strip over a framed web app. The slot (the Stack and its overlays) is always the
 * same child of the same parent, so a bar appearing or leaving never remounts a route.
 */
import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { usePathname, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";

import { frameController } from "../apps/frame-controller.js";
import { ShellStrip } from "../apps/ShellStrip.js";
import { useActiveWebApp, useShellRailShown } from "../apps/use-shell.js";
import { useWebStripStore } from "../apps/web-strip-store.js";
import { usePluginChrome } from "../plugins/plugin-chrome.js";
import { TopInsetSpentContext } from "../navigation/shell-top-inset.js";
import { backTarget, resolveBack } from "./shell-frame-model.js";
import { topHeader, useShellHeaderStore } from "./shell-header-store.js";
import { ShellBottomBar } from "./ShellBottomBar.js";
import { ShellTopBar } from "./ShellTopBar.js";
import { isMediaPath, viewerApp, viewerFrameBars, viewerRootActions } from "./viewer-app.js";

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
  const bars = viewerFrameBars(path, { active: webApp === null ? "viewer" : "web" });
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
  const declared = useShellHeaderStore((s) => topHeader(s.owners));
  // An inner screen wears the bar only where it declared a header AND the route is one the
  // frame covers (`ScreenHeader` then draws nothing); a screen that draws its own header
  // without declaring (camera detail, an open grid, the rest of the inventory) is left alone.
  const showInner = bars.top === "inner" && declared !== null;
  const showTop = bars.top === "root" || showInner;
  const showBottom = bars.bottom && showTop;
  // A web app wears the strip instead of a top bar and no bottom bar; it spends the top inset.
  // A plugin that declared a header (or asked for the whole window) draws no strip: its own
  // frame draws the top bar, or nothing.
  const pluginChrome = usePluginChrome();
  const pluginOwnsTop = webApp?.plugin === true && pluginChrome.kind !== "strip";
  const showWeb = bars.top === "web" && webApp !== null && !pluginOwnsTop;
  // A declared overlay bar floats over the page: the page runs under the status bar and
  // spends the inset itself.
  const overlay = showInner && declared?.overlay === true;
  const insetSpent = (showTop && !overlay) || showWeb;
  // Back is resolved when pressed (the stack may have changed since the render); whether the
  // bar draws a Back at all is known without it: an inner screen's owner is never "none".
  const backWanted =
    resolveBack(declared?.back, backTarget(viewerApp, path, true)).kind !==
    "none";
  const inner = {
    onBack: backWanted
      ? (): void => {
          const intent = resolveBack(
            declared?.back,
            backTarget(viewerApp, path, router.canGoBack()),
          );
          if (intent.kind === "custom") intent.run();
          else if (intent.kind === "pop") router.back();
          else if (intent.kind === "replace") router.replace(intent.href);
        }
      : null,
  };
  return (
    <>
      <View style={styles.frame}>
        {showTop ? (
          <View style={overlay ? styles.overlayBar : undefined} pointerEvents="box-none">
            <ShellTopBar
              pathname={pathname}
              rootActions={rootActions}
              inner={showInner ? inner : undefined}
              overlay={overlay}
            />
          </View>
        ) : null}
        {showWeb ? (
          <ShellStrip
            title={webApp.title}
            local={webStrip.local}
            railShown={railShown}
            onReload={webStrip.reloadable ? () => void frameController.reload() : undefined}
          />
        ) : null}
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
  overlayBar: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 1 },
});
