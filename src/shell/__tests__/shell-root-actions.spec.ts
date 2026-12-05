/**
 * @vitest-environment jsdom
 *
 * A root page's actions (planning#915 step 5b, planning#956): a page not yet moved to its own
 * `ScreenToolbar` still declares them through `useShellHeader`; the frame draws them in a toolbar
 * UNDER the one shell bar (the bell stays in the bar), and the page itself draws no row or
 * floating button for them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";

import { useAppStore } from "../../apps/app-store.js";
import { Plus, RefreshCw } from "../../lib/icons.js";
import { GridsScreen } from "../../screens/GridsScreen.js";
import { useGridStore, type Grid } from "../../store/grid-store.js";
import { mountScreen, TEST_SERVER_ID } from "../../testing/mount.js";
import { resetRouterStub, setTestPathname } from "../../testing/native-stubs/expo-router.js";
import { ShellFrame } from "../ShellFrame.js";
import { useShellHeaderStore } from "../shell-header-store.js";
import type { ShellActionDecl } from "../shell-frame-types.js";
import { useShellHeader } from "../use-shell-header.js";

vi.mock("../../connection/ConnectionProvider.js", async () =>
  (await import("../../testing/connection-stub.js")).connectionStubModule(),
);

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

const onPress = vi.fn();
const ACTION: ShellActionDecl = {
  id: "demo",
  icon: Plus,
  label: "Demo action",
  onPress,
  testID: "demo-action",
};

function Declares({ actions }: { readonly actions: readonly ShellActionDecl[] }): null {
  useShellHeader({ actions });
  return null;
}

function mountRoot(pathname: string, child: React.ReactElement): ReturnType<typeof mountScreen> {
  setTestPathname(pathname);
  return mountScreen(
    React.createElement(
      ShellFrame,
      null,
      child,
      React.createElement("div", { "data-testid": "slot" }, "slot"),
    ),
    { pathname },
  );
}

beforeEach(() => {
  resetRouterStub();
  onPress.mockClear();
  useAppStore.getState().closeShellSheet();
  useShellHeaderStore.setState({ owners: [] });
});
afterEach(cleanup);

describe("a root page's declared actions are drawn in a toolbar under the shell bar", () => {
  it("a declared action sits in the toolbar, the bell in the bar, and presses through", () => {
    const view = mountRoot("/cameras", React.createElement(Declares, { actions: [ACTION] }));
    const action = view.getByTestId("demo-action");
    expect(view.getByTestId("screen-toolbar").contains(action)).toBe(true);
    expect(view.getByTestId("shell-top-bar").contains(action)).toBe(false);
    expect(view.getByTestId("shell-top-bar").contains(view.getByTestId("shell-top-bar-bell"))).toBe(true);
    expect(action.getAttribute("aria-label")).toBe("Demo action");
    fireEvent.click(action);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("nothing declared: the bar has the bell and no page action", () => {
    const view = mountRoot("/cameras", React.createElement("span"));
    expect(view.getByTestId("shell-top-bar-bell")).toBeTruthy();
    expect(view.queryByTestId("demo-action")).toBeNull();
  });
});

describe("a root page no longer draws the buttons it declared", () => {
  it("Grids: the create '+' is in the toolbar (grids-create) and not in the page", () => {
    useGridStore.setState({
      grids: [{ id: "g1", name: "Wall", serverId: TEST_SERVER_ID, cameraIds: [1] } satisfies Grid],
      hydrated: true,
    });
    const view = mountRoot("/grids", React.createElement(GridsScreen));
    const create = view.getByTestId("grids-create");
    expect(view.getByTestId("screen-toolbar").contains(create)).toBe(true);
    expect(view.getAllByTestId("grids-create")).toHaveLength(1);
  });

  it("Scenes: refresh is declared into the toolbar, with no ScreenHeader of its own", () => {
    const src = readFileSync(path.join(SRC, "screens/scenes/ScenesScreen.tsx"), "utf8");
    expect(src).toContain("useShellHeader({ actions })");
    expect(src).not.toMatch(/<ScreenHeader/);
    expect(src).toContain("scenes-action-refresh");
    expect(RefreshCw).toBeTruthy();
  });
});
