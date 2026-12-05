/**
 * ShellTopBar — the frame's top bar for the Viewer and the apps with native routes
 * (planning#915, #956). It is CONSTANT: one `ShellBar` on every screen, never retitled, hidden or
 * made transparent by a screen. It shows the current app's name (the `app-source` label), the
 * user's avatar where no shell rail carries it (it opens the one shell sheet and wears the
 * Activity centre's state) and the shell's own buttons (the bell). A section's title, Back and
 * actions are the page's own `ScreenToolbar`.
 *
 * It spends the top safe-area inset once; the screens below read `useScreenTopInset()` and
 * spend none (`TopInsetSpentContext`, provided by `ShellFrame`).
 */
import React, { memo } from "react";

import { ShellAvatarButton } from "../apps/ShellAvatarButton.js";
import { useShellApps, useShellRailShown } from "../apps/use-shell.js";
import { homeBarVariant } from "../navigation/bar-kind.js";
import { RootActionButton, ShellBar } from "./ShellBar.js";
import type { ShellActionDecl } from "./shell-frame-types.js";

export { RootActionButton };

export const SHELL_TOP_BAR_TEST_ID = "shell-top-bar";

export interface ShellTopBarProps {
  /** The app's own shell buttons (the Viewer's bell), already bound to the router. */
  readonly rootActions: readonly ShellActionDecl[];
}

export const ShellTopBar = memo(function ShellTopBar({
  rootActions,
}: ShellTopBarProps): React.JSX.Element {
  const railShown = useShellRailShown();
  const shell = useShellApps();
  const appName = shell.apps.find((app) => app.selected)?.label ?? "";
  return (
    <ShellBar
      testID={SHELL_TOP_BAR_TEST_ID}
      railShown={railShown}
      leading={homeBarVariant({ railShown }) === "phone" ? <ShellAvatarButton kind="full" /> : null}
      appName={appName}
      actions={rootActions}
    />
  );
});
