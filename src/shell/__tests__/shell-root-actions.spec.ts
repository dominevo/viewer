/**
 * @vitest-environment jsdom
 *
 * A root page's actions live in the frame's top bar (planning#915, step 5b): the page declares
 * them through `useShellHeader`, the root bar draws them before the bell, and the page itself no
 * longer draws a row or a floating button for them.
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
import { splitRootActions } from "../ShellTopBar.js";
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

describe("the root bar draws the focused page's declared actions", () => {
  it("a declared action sits in the bar BEFORE the bell, and presses through", () => {
    const view = mountRoot("/cameras", React.createElement(Declares, { actions: [ACTION] }));
    const bar = view.getByTestId("shell-top-bar");
    const action = view.getByTestId("demo-action");
    const bell = view.getByTestId("shell-top-bar-bell");
    expect(bar.contains(action)).toBe(true);
    expect(action.compareDocumentPosition(bell) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(action.getAttribute("aria-label")).toBe("Demo action");
    fireEvent.click(action);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("nothing declared: the bar has the bell and no page action", () => {
    const view = mountRoot("/cameras", React.createElement("span"));
    expect(view.getByTestId("shell-top-bar-bell")).toBeTruthy();
    expect(view.queryByTestId("demo-action")).toBeNull();
  });

  it("past two page actions the extras move behind one overflow, the first stays", () => {
    const more: ShellActionDecl[] = ["a", "b", "c"].map((id) => ({ ...ACTION, id, testID: id }));
    const split = splitRootActions(more, 2);
    expect(split.inline.map((a) => a.id)).toEqual(["a"]);
    expect(split.overflow.map((a) => a.id)).toEqual(["b", "c"]);
    expect(splitRootActions(more.slice(0, 2), 2).overflow).toEqual([]);
    expect(splitRootActions(more, null).inline).toHaveLength(3);
  });
});

describe("a root page no longer draws the buttons it declared", () => {
  it("Grids: the create '+' is in the bar (grids-create) and not in the page", () => {
    useGridStore.setState({
      grids: [{ id: "g1", name: "Wall", serverId: TEST_SERVER_ID, cameraIds: [1] } satisfies Grid],
      hydrated: true,
    });
    const view = mountRoot("/grids", React.createElement(GridsScreen));
    const create = view.getByTestId("grids-create");
    expect(view.getByTestId("shell-top-bar").contains(create)).toBe(true);
    expect(view.getAllByTestId("grids-create")).toHaveLength(1);
  });

  it("Scenes: refresh is declared into the bar, with no ScreenHeader of its own", () => {
    const src = readFileSync(path.join(SRC, "screens/scenes/ScenesScreen.tsx"), "utf8");
    expect(src).toContain("useShellHeader({ actions })");
    expect(src).not.toMatch(/<ScreenHeader/);
    expect(src).toContain("scenes-action-refresh");
    expect(RefreshCw).toBeTruthy();
  });
});
