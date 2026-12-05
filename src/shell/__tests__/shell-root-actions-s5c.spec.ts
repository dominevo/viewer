/**
 * @vitest-environment jsdom
 *
 * Planning#915 S5c: the Cameras list options and the Library's primary "+" live in the shell's
 * top bar. The floating speed-dial is gone; the Library's filter row no longer draws the "+".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";

import { useAppStore } from "../../apps/app-store.js";
import { useReelFilterStore, type ReelFilter } from "../../store/reel-filter-store.js";
import { CamerasScreen } from "../../screens/CamerasScreen.js";
import { FaceReviewScreen } from "../../screens/faces/FaceReviewScreen.js";
import { ArtifactsScreen } from "../../screens/artifacts/ArtifactsScreen.js";
import { mountScreen } from "../../testing/mount.js";
import { resetRouterStub, routerCalls, setTestPathname } from "../../testing/native-stubs/expo-router.js";
import { ShellFrame } from "../ShellFrame.js";
import { useShellHeaderStore } from "../shell-header-store.js";

vi.mock("../../connection/ConnectionProvider.js", async () =>
  (await import("../../testing/connection-stub.js")).connectionStubModule(),
);

const hubCameras: { id: number; name: string }[] = [];
vi.mock("../../data/use-cameras.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../data/use-cameras.js")>()),
  useCameras: () => ({ data: hubCameras, refetch: async () => undefined }),
}));

const ALL: ReelFilter = { classes: [] };
const DEFAULT_PRESET: ReelFilter = { classes: null };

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
  hubCameras.length = 0;
});
afterEach(cleanup);

describe("Cameras: the list options are one bar action", () => {
  it("the toolbar has the menu action; pressing it shows the items; no speed-dial remains", async () => {
    const view = mountRoot("/cameras", React.createElement(CamerasScreen));
    const bar = view.getByTestId("screen-toolbar");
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
    useReelFilterStore.setState({ filter: ALL });
    const view = mountRoot("/cameras", React.createElement(CamerasScreen));
    expect(view.queryByTestId("cameras-reel-filter-dot")).toBeNull();
    cleanup();
    useReelFilterStore.setState({ filter: DEFAULT_PRESET });
    const narrowed = mountRoot("/cameras", React.createElement(CamerasScreen));
    const dot = narrowed.getByTestId("cameras-reel-filter-dot");
    expect(narrowed.getByTestId("cameras-list-menu").contains(dot)).toBe(true);
  });
});

describe("Library: the primary '+' is in the bar once, not in the filter row", () => {
  it("Faces: new person is in screen-toolbar exactly once", () => {
    const view = mountRoot("/events", React.createElement(FaceReviewScreen));
    const all = view.getAllByTestId("face-review-action-new-person");
    expect(all).toHaveLength(1);
    expect(view.getByTestId("screen-toolbar").contains(all[0] as HTMLElement)).toBe(true);
    expect(view.getByTestId("face-review-filter-bar").contains(all[0] as HTMLElement)).toBe(false);
  });

  for (const [name, pathname, element] of [
    ["embedded in the Library", "/events", React.createElement(ArtifactsScreen, { embedded: true })],
    ["as a stacked route", "/artifacts", React.createElement(ArtifactsScreen)],
  ] as const) {
    it(`Artifacts ${name}: the bar '+' is there once, opens the camera options, and a pick creates the export`, async () => {
      hubCameras.push({ id: 7, name: "Garden" });
      const view = mountRoot(pathname, element);
      const all = view.getAllByTestId("artifacts-action-create-export");
      expect(all).toHaveLength(1);
      const plus = all[0] as HTMLElement;
      expect(view.getByTestId("screen-toolbar").contains(plus)).toBe(true);
      expect(view.getByTestId("artifacts-filter-bar").contains(plus)).toBe(false);
      if (pathname === "/artifacts") {
        expect(view.getByTestId("screen-toolbar").textContent).toContain("Media");
      }
      expect(view.queryByText("Garden")).toBeNull();
      fireEvent.click(plus);
      const option = await view.findByText("Garden");
      fireEvent.click(option);
      await waitFor(() =>
        expect(JSON.stringify(routerCalls().map((c) => c.target))).toContain('"pathname":"/camera/[id]","params":{"id":"7"'),
      );
    });
  }
});
