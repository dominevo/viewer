/**
 * ShellFrame — the chrome the shell draws around the app's screens (planning#915). The top bar (a root's, or an
 * inner screen's) and the bottom bar of the Viewer, or the web strip over a framed web app. The slot (the Stack and its overlays) is always the
 * same child of the same parent, so a bar appearing or leaving never remounts a route.
 */
import React from "react";
import { StyleSheet, View } from "react-native";
import { usePathname } from "expo-router";

import { frameController } from "../apps/frame-controller.js";
import { ShellStrip } from "../apps/ShellStrip.js";
import { useAppStore } from "../apps/app-store.js";
import { useActiveWebApp, useShellRailShown } from "../apps/use-shell.js";
import { useWebStripStore } from "../apps/web-strip-store.js";
import { usePluginChrome } from "../plugins/plugin-chrome.js";
import { TopInsetSpentContext } from "../navigation/shell-top-inset.js";
import { headerFor, useShellHeaderStore } from "./shell-header-store.js";
import { ShellBottomBar } from "./ShellBottomBar.js";
import { ShellTopBar } from "./ShellTopBar.js";
import { viewerFrameBars } from "./viewer-app.js";
import { shellPageBars } from "./shell-pages.js";
import { isShellScreenPath } from "../apps/native-route.js";

export interface ShellFrameProps {
  /** The slot: the navigator, always the same child of the same parent. */
  readonly children: React.ReactNode;
  /** Layers over the whole content box, the top bar included (player, sheets, connection state). */
  readonly overlays?: React.ReactNode;
}

export function ShellFrame({ children, overlays }: ShellFrameProps): React.JSX.Element {
  const pathname = usePathname();
  // The index route lands on the Cameras tab.
  const path = pathname === "/" ? "/cameras" : pathname;
  const webApp = useActiveWebApp();
  const railShown = useShellRailShown();
  const webStrip = useWebStripStore();
  // The user's own fullscreen (a camera turned to landscape, the grid wall) is the only thing
  // that takes the bar away; no screen can hide or retitle it (planning#956).
  const immersive = useAppStore((s) => s.immersiveOwners.length > 0);
  // A page of the shell wears the shell's bars, whichever child app is under it.
  const bars = isShellScreenPath(path)
    ? shellPageBars(path)
    : viewerFrameBars(path, {
        active: webApp === null ? "viewer" : "web",
        immersive: webApp === null && immersive,
      });
  // The shell's bar is constant: it is drawn on every route the frame covers (roots and inner
  // screens alike) and by every web app, whatever a screen declares (planning#956).
  const showTop = bars.top === "root" || bars.top === "inner";
  const showBottom = bars.bottom && showTop;
  // A web app wears the same bar as its strip, and no bottom bar. A plugin that asked for the
  // whole window (a user's fullscreen) draws none.
  const pluginChrome = usePluginChrome();
  const showWeb = bars.top === "web" && webApp !== null && pluginChrome.kind !== "none";
  const insetSpent = showTop || showWeb;
  // The one bar draws what the focused screen declared; a plugin app's claims go into the strip.
  const declared = useShellHeaderStore((s) => headerFor(s.owners, webApp !== null));
  // A plugin's Back is its own handler (it has no route the model could resolve).
  const pluginBack = webApp !== null && typeof declared?.back === "function" ? declared.back : undefined;
  return (
    <>
      <View style={styles.frame}>
        {showTop ? <ShellTopBar pathname={path} form={bars.top === "root" ? "root" : "inner"} /> : null}
        {showWeb ? (
          <ShellStrip
            title={webApp.title}
            railShown={railShown}
            back={!webApp.plugin}
            onReload={webStrip.reloadable ? () => void frameController.reload() : undefined}
            header={webApp.plugin ? declared : null}
            onHeaderBack={pluginBack}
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
});
