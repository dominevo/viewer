/**
 * ShellTopBar — the frame's ONE top bar for the Viewer and the apps with native routes
 * (planning#915, planning#964). It draws what the focused screen declared (`ScreenHeader` /
 * `useShellHeader`) in the shell bar and nothing else:
 *
 *   - a section ROOT: [avatar] Title … [actions] (beside the shell rail the avatar is the rail's,
 *     so the bar is just Title … [actions]); a root that declared no title wears its section's name;
 *   - a PUSHED page: [‹] Title … [actions], no avatar; a screen that declared no title (the
 *     camera's picture) is title-less, its left and right controls held in the bar.
 *
 * No bell: notifications are a standalone app. No second toolbar row under it. The frame decides
 * what Back does (`useToolbarBack`). It spends the top safe-area inset once; the screens below
 * read `useScreenTopInset()` and spend none (`TopInsetSpentContext`, provided by `ShellFrame`).
 */
import React, { memo } from "react";
import { useTranslation } from "react-i18next";

import { ShellAvatarButton } from "../apps/ShellAvatarButton.js";
import { useShellRailShown } from "../apps/use-shell.js";
import { homeBarVariant } from "../navigation/bar-kind.js";
import { isItemActive, routeItems } from "../navigation/nav-items.js";
import { BAR_BACK_STYLE, RootActionButton, ShellBar } from "./ShellBar.js";
import { ShellBackButton } from "./ShellBackButton.js";
import { headerFor, useShellHeaderStore } from "./shell-header-store.js";
import { useToolbarBack } from "./use-toolbar-back.js";

export { RootActionButton };

export const SHELL_TOP_BAR_TEST_ID = "shell-top-bar";
export const SHELL_BACK_TEST_ID = "shell-back";

export interface ShellTopBarProps {
  /** Current route path, for a root's own title. */
  readonly pathname: string;
  /** `root` = avatar form, `inner` = Back form. */
  readonly form: "root" | "inner";
}

export const ShellTopBar = memo(function ShellTopBar({
  pathname,
  form,
}: ShellTopBarProps): React.JSX.Element {
  const { t } = useTranslation();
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
    ) : homeBarVariant({ railShown }) === "phone" ? (
      <ShellAvatarButton kind="full" />
    ) : null;
  return (
    <ShellBar
      testID={SHELL_TOP_BAR_TEST_ID}
      railShown={railShown}
      leading={leading}
      title={title}
      subtitle={declared?.subtitle}
      leftActions={declared?.leftActions}
      actions={declared?.actions ?? []}
      overflowActions={declared?.overflowActions}
      right={declared?.right}
    />
  );
});
