/**
 * @vitest-environment jsdom
 *
 * Planning#915 S5c: the Library's primary "+" lives in the shell's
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

const hubCameras: { id: number; name: string; features?: string[]; online?: boolean; disabled?: boolean; originalName?: string; hidden?: boolean; location?: null; areaId?: null; type?: string }[] = [];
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

describe("Cameras: the list tools are the last two chips of the filter row (planning#1201)", () => {
  it("the top bar has no list-options button; Appearance and Edit list are labelled chips; Appearance opens its sheet", async () => {
    hubCameras.push({ id: 1, name: "Porch", features: [], online: true, disabled: false, originalName: "Porch", hidden: false, location: null, areaId: null, type: "camera" });
    const view = mountRoot("/cameras", React.createElement(CamerasScreen));
    const bar = view.getByTestId("shell-top-bar");
    expect(view.queryByTestId("cameras-list-menu")).toBeNull();
    expect(bar.querySelector('[aria-label="Camera list options"]')).toBeNull();
    expect(existsSync(path.join(SRC, "components/cameras/CamerasFab.tsx"))).toBe(false);
    const appearance = view.getByLabelText("Appearance");
    const edit = view.getByLabelText("Edit list");
    expect(bar.contains(appearance)).toBe(false);
    expect(appearance.textContent).toBe("Appearance");
    expect(edit.textContent).toBe("Edit list");
    expect(appearance.compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(appearance);
    expect(await view.findByText("Display options")).toBeTruthy();
  });

  it("the bar button carries no reel-filter dot any more", () => {
    useReelFilterStore.setState({ filter: DEFAULT_PRESET });
    const view = mountRoot("/cameras", React.createElement(CamerasScreen));
    expect(view.queryByTestId("cameras-reel-filter-dot")).toBeNull();
  });
});

describe("Cameras: every filter is in one bar, with Reset first", () => {
  const press = (el: HTMLElement | null | undefined): void => {
    fireEvent.click(el as Element);
  };
  const chip = (view: ReturnType<typeof mountScreen>, text: string): HTMLElement | undefined =>
    [...view.container.querySelectorAll<HTMLElement>('[role="button"]')].find((e) => e.textContent?.startsWith(text));
  // The bar belongs to a hub that HAS cameras (it is not drawn over an empty fleet).
  const mount = () => {
    hubCameras.push({ id: 1, name: "Porch", features: [], online: true, disabled: false, originalName: "Porch", hidden: false, location: null, areaId: null, type: "camera" });
    return mountRoot("/cameras", React.createElement(CamerasScreen));
  };

  it("Reset is hidden while everything is default, and the reel chip is not lit either", () => {
    useReelFilterStore.setState({ filter: DEFAULT_PRESET });
    const view = mount();
    expect(chip(view, "Reset")).toBeUndefined();
    expect(chip(view, "Recent events")?.getAttribute("aria-pressed") ?? chip(view, "Recent events")?.getAttribute("aria-selected")).not.toBe("true");
  });

  it("the reel filter is a chip that opens its sheet; the reel narrowing shows Reset, and Reset restores the default", () => {
    useReelFilterStore.setState({ filter: ALL });
    const view = mount();
    expect(chip(view, "Recent events")).toBeDefined();
    press(chip(view, "Reset"));
    expect(useReelFilterStore.getState().filter).toEqual(DEFAULT_PRESET);
    expect(chip(view, "Reset")).toBeUndefined();
  });

  it("Reset turns Motion order off", () => {
    useReelFilterStore.setState({ filter: DEFAULT_PRESET });
    const view = mount();
    press(chip(view, "Motion"));
    expect(chip(view, "Reset")).toBeDefined();
    press(chip(view, "Reset"));
    expect(chip(view, "Reset")).toBeUndefined();
  });

  it("Reset puts the area selector back on All", async () => {
    useReelFilterStore.setState({ filter: DEFAULT_PRESET });
    const view = mount();
    press(chip(view, "Area"));
    press(await view.findByTestId("cameras-location-facet-option-fav"));
    expect(chip(view, "Area")?.textContent).toContain("Favourites");
    press(chip(view, "Reset"));
    expect(chip(view, "Area")?.textContent).not.toContain("Favourites");
    expect(chip(view, "Reset")).toBeUndefined();
  });

  it("Reset is the FIRST control of the bar, with its word", () => {
    useReelFilterStore.setState({ filter: ALL });
    const view = mount();
    const bar = view.container.querySelector('[aria-label="Filter by area"]') as HTMLElement;
    const first = bar.querySelector('[role="button"]') as HTMLElement;
    expect(first.textContent).toBe("Reset");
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
      expect(view.getByTestId("shell-top-bar").contains(plus)).toBe(true);
      expect(view.getByTestId("artifacts-filter-bar").contains(plus)).toBe(false);
      if (pathname === "/artifacts") {
        expect(view.getByTestId("shell-top-bar").textContent).toContain("Media");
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
