/**
 * ShellTopBar — the frame's ONE top bar for the Viewer and the apps with native routes
 * (planning#915, planning#964). It draws what the focused screen declared (`ScreenHeader` /
 * `useShellHeader`) in the shell bar and nothing else:
 *
 *   - a section ROOT: [app tile] Title … [actions] (beside the shell rail the rail carries the apps,
 *     so the bar is just Title … [actions]); a root that declared no title wears its section's name;
 *   - a PUSHED page: [‹] Title … [actions], no app tile; a screen that declared no title (the
 *     camera's picture) is title-less, its left and right controls held in the bar.
 *
 * No bell: notifications are a standalone app. No second toolbar row under it. The frame decides
 * what Back does (`useToolbarBack`). It spends the top safe-area inset once; the screens below
 * read `useScreenTopInset()` and spend none (`TopInsetSpentContext`, provided by `ShellFrame`).
 */
import React, { memo } from "react";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";

import { ShellAppTile } from "../apps/ShellAppTile.js";
import { GENERAL_SETTINGS_PATH } from "../apps/shell-model.js";
import { useShellRailShown } from "../apps/use-shell.js";
import { homeBarVariant } from "../navigation/bar-kind.js";
import { Settings } from "../lib/icons.js";
import { isItemActive, routeItems } from "../navigation/nav-items.js";
import { BAR_BACK_STYLE, RootActionButton, ShellBar } from "./ShellBar.js";
import { ShellBackButton } from "./ShellBackButton.js";
import { isAdminFrame } from "./admin-frame.js";
import { headerFor, useShellHeaderStore } from "./shell-header-store.js";
import type { ShellActionDecl } from "./shell-frame-types.js";
import { useToolbarBack } from "./use-toolbar-back.js";

export { RootActionButton };

export const SHELL_TOP_BAR_TEST_ID = "shell-top-bar";
export const SHELL_BACK_TEST_ID = "shell-back";
export const SHELL_ADMIN_SETTINGS_TEST_ID = "shell-admin-settings";

export interface ShellTopBarProps {
  /** Current route path, for a root's own title. */
  readonly pathname: string;
  /** `root` = app-tile form, `inner` = Back form. */
  readonly form: "root" | "inner";
}

export const ShellTopBar = memo(function ShellTopBar({
  pathname,
  form,
}: ShellTopBarProps): React.JSX.Element {
  const { t } = useTranslation();
  const router = useRouter();
  const adminFrame = isAdminFrame();
  const railShown = useShellRailShown();
  const declared = useShellHeaderStore((s) => headerFor(s.owners, false));
  const onBack = useToolbarBack(declared?.back);
  const section = routeItems.find((tab) => isItemActive(pathname, tab.segment));
  // A root with no declared title wears its section's name; an inner page with none is title-less.
  const title =
    declared?.title ?? (form === "root" && section !== undefined ? t(`nav.${section.key}`) : undefined);
  const leading =
    form === "inner" ? (
      onBack === undefined ? null : (
        <ShellBackButton testID={SHELL_BACK_TEST_ID} onPress={onBack} style={BAR_BACK_STYLE} />
      )
    ) : adminFrame ? null : homeBarVariant({ railShown }) === "phone" ? (
      <ShellAppTile />
    ) : null;
  // Framed by the admin UI there is no avatar sheet: a gear on the roots opens the shell's settings (planning#1055).
  const gear: readonly ShellActionDecl[] =
    adminFrame && form === "root"
      ? [
          {
            id: "admin-frame-settings",
            icon: Settings,
            label: t("v2.adminFrame.settings"),
            testID: SHELL_ADMIN_SETTINGS_TEST_ID,
            onPress: () => router.push(GENERAL_SETTINGS_PATH),
          },
        ]
      : [];
  return (
    <ShellBar
      testID={SHELL_TOP_BAR_TEST_ID}
      railShown={railShown}
      leading={leading}
      title={title}
      subtitle={declared?.subtitle}
      leftActions={declared?.leftActions}
      leftActionsStyle={declared?.leftActionsStyle}
      actions={[...(declared?.actions ?? []), ...gear]}
      overflowActions={declared?.overflowActions}
      right={declared?.right}
      actionsStyle={declared?.actionsStyle}
      logo={declared?.logo}
      onTitlePress={declared?.onTitlePress}
      titleBadge={declared?.titleBadge}
    />
  );
});
