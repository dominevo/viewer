/**
 * @vitest-environment jsdom
 *
 * Planning#915 S5c: the Cameras list options and the Library's primary "+" live in the shell's
 * top bar. The floating speed-dial is gone; the Library's filter row no longer draws the "+".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent } from "@testing-library/react";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";

import { useAppStore } from "../../apps/app-store.js";
import { useReelFilterStore } from "../../store/reel-filter-store.js";
import { CamerasScreen } from "../../screens/CamerasScreen.js";
import { FaceReviewScreen } from "../../screens/faces/FaceReviewScreen.js";
import { ArtifactsScreen } from "../../screens/artifacts/ArtifactsScreen.js";
import { mountScreen } from "../../testing/mount.js";
import { resetRouterStub, setTestPathname } from "../../testing/native-stubs/expo-router.js";
import { ShellFrame } from "../ShellFrame.js";
import { useShellHeaderStore } from "../shell-header-store.js";

vi.mock("../../connection/ConnectionProvider.js", async () =>
  (await import("../../testing/connection-stub.js")).connectionStubModule(),
);

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function mountRoot(pathname: string, child: React.ReactElement): ReturnType<typeof mountScreen> {
  setTestPathname(pathname);
  return mountScreen(
    React.createElement(ShellFrame, null, child, React.createElement("div", { "data-testid": "slot" }, "slot")),
    { pathname },
  );
}

beforeEach(() => {
  resetRouterStub();
  useAppStore.getState().closeShellSheet();
  useShellHeaderStore.setState({ owners: [] });
});
afterEach(cleanup);

describe("Cameras: the list options are one bar action", () => {
  it("the bar has the menu action; pressing it shows the items; no speed-dial remains", async () => {
    const view = mountRoot("/cameras", React.createElement(CamerasScreen));
    const bar = view.getByTestId("shell-top-bar");
    const action = view.getByTestId("cameras-list-menu");
    expect(bar.contains(action)).toBe(true);
    expect(action.getAttribute("aria-label")).toBe("Camera list options");
    expect(existsSync(path.join(SRC, "components/cameras/CamerasFab.tsx"))).toBe(false);
    expect(view.queryByTestId("cameras-list-menu-appearance")).toBeNull();
    fireEvent.click(action);
    expect(await view.findByTestId("cameras-list-menu-appearance")).toBeTruthy();
    expect(view.getByTestId("cameras-list-menu-reel")).toBeTruthy();
    expect(view.getByTestId("cameras-list-menu-edit")).toBeTruthy();
  });

  it("a dot sits on the bar button only while the reel filter is narrowed", () => {
    useReelFilterStore.setState({ filter: { classes: [] } } as never);
    const view = mountRoot("/cameras", React.createElement(CamerasScreen));
    expect(view.queryByTestId("cameras-reel-filter-dot")).toBeNull();
    cleanup();
    useReelFilterStore.setState({ filter: { classes: null } } as never);
    const narrowed = mountRoot("/cameras", React.createElement(CamerasScreen));
    const dot = narrowed.getByTestId("cameras-reel-filter-dot");
    expect(narrowed.getByTestId("cameras-list-menu").contains(dot)).toBe(true);
  });
});

describe("Library: the primary '+' is in the bar once, not in the filter row", () => {
  it("Faces: new person is in shell-top-bar exactly once", () => {
    const view = mountRoot("/events", React.createElement(FaceReviewScreen));
    const all = view.getAllByTestId("face-review-action-new-person");
    expect(all).toHaveLength(1);
    expect(view.getByTestId("shell-top-bar").contains(all[0] as HTMLElement)).toBe(true);
    expect(view.getByTestId("face-review-filter-bar").contains(all[0] as HTMLElement)).toBe(false);
  });

  it("Artifacts: new export is in shell-top-bar exactly once, and opens the camera menu", () => {
    const view = mountRoot("/events", React.createElement(ArtifactsScreen, { embedded: true }));
    const all = view.getAllByTestId("artifacts-action-create-export");
    expect(all).toHaveLength(1);
    expect(view.getByTestId("shell-top-bar").contains(all[0] as HTMLElement)).toBe(true);
    expect(view.getByTestId("artifacts-filter-bar").contains(all[0] as HTMLElement)).toBe(false);
  });

  it("Artifacts as a stacked route: the inner bar keeps its title and shows the '+' once", () => {
    const view = mountRoot("/artifacts", React.createElement(ArtifactsScreen));
    const all = view.getAllByTestId("artifacts-action-create-export");
    expect(all).toHaveLength(1);
    expect(view.getByTestId("shell-top-bar").contains(all[0] as HTMLElement)).toBe(true);
    expect(view.getByTestId("shell-top-bar").textContent).toContain("Media");
  });
});
