/**
 * The shell's own pages (General settings, Account, a server's settings page), as the navigation declaration the frame reads
 * for them (planning#1267). They are screens of the shell stack, not of any child app: no entry owns them and no app's bottom
 * bar carries them (planning#915 Q4). A cold link has nothing to pop, so Back lands on the app the shell opens.
 */
import { VIEWER_HOME_ROUTE, isShellScreenPath } from "../apps/native-route.js";
import { cleanPath, frameBars } from "./shell-frame-model.js";
import type { ShellAppNav, FrameBars } from "./shell-frame-types.js";
import { GENERAL_SETTINGS_PATH, ACCOUNT_PATH, CALL_PATH } from "../apps/shell-model.js";

/** The owner every shell page reports: the shell itself, which is also the home Back lands on. */
export const SHELL_OWNER = "shell";

export const shellPagesApp: ShellAppNav = {
  appId: null,
  sections: [],
  hiddenRoots: [{ id: SHELL_OWNER, label: { key: "nav.cameras", fallback: "Cameras" }, icon: "cameras", path: VIEWER_HOME_ROUTE }],
  ownerOf: (pathname) => (isShellScreenPath(cleanPath(pathname)) ? SHELL_OWNER : null),
  bottomBarHiddenFor: [GENERAL_SETTINGS_PATH, ACCOUNT_PATH, CALL_PATH],
  carriesInnerBar: () => true,
};

/** The bars a shell page wears: the inner top bar, no bottom bar. */
export function shellPageBars(pathname: string): FrameBars {
  return frameBars({ pathname, nav: shellPagesApp, active: "viewer", immersive: false, keyboardOpen: false });
}
