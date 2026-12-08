/**
 * @vitest-environment jsdom
 *
 * The viewer framed by the admin UI (planning#1055): no rail, no web-app strip, no avatar, no sheet;
 * a gear on the root bars only in that mode; the hub switch and sign-out rows gone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";

import { useAppStore } from "../../apps/app-store.js";
import { ShellLayout } from "../../apps/ShellLayout.js";
import { shellRows } from "../../apps/shell-model.js";
import { setTestPlatform } from "../../testing/platform-control.js";
import { mountScreen } from "../../testing/mount.js";
import { resetRouterStub, routerCalls, setTestPathname } from "../../testing/native-stubs/expo-router.js";
import { IPAD_LANDSCAPE, setTestViewport } from "../../testing/viewport-control.js";
import { ADMIN_FRAME_STORAGE_KEY } from "../admin-frame.js";
import { ShellFrame } from "../ShellFrame.js";
import { useShellHeaderStore } from "../shell-header-store.js";

vi.mock("../../connection/ConnectionProvider.js", async () =>
  (await import("../../testing/connection-stub.js")).connectionStubModule(),
);
vi.mock("../../data/use-apps.js", () => ({
  useAppCatalog: () => ({
    refetch: () => undefined,
    catalog: {
      status: "answered",
      apps: [
        { addonId: "addon-viewer", app: { id: "viewer", label: { key: "apps.viewer", fallback: "Dominevo" }, entry: { kind: "web", path: "/viewer/dominevo" } } },
      ],
    },
  }),
}));

function frame(pathname: string): ReturnType<typeof mountScreen> {
  setTestPathname(pathname);
  return mountScreen(
    React.createElement(ShellFrame, null, React.createElement("div", { "data-testid": "slot" }, "slot")),
    { pathname },
  );
}

beforeEach(() => {
  resetRouterStub();
  useAppStore.getState().closeShellSheet();
  useShellHeaderStore.setState({ owners: [] });
  window.sessionStorage.clear();
  setTestPlatform("web");
});
afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
});

describe("shell pieces in the admin frame", () => {
  it("outside the mode: the avatar is drawn and there is no gear", () => {
    const view = frame("/cameras");
    expect(view.getByTestId("shell-avatar-button")).toBeTruthy();
    expect(view.queryByTestId("shell-admin-settings")).toBeNull();
  });

  it("in the mode: no avatar (no sheet), the bar and bottom tabs stay", () => {
    window.sessionStorage.setItem(ADMIN_FRAME_STORAGE_KEY, "1");
    const view = frame("/cameras");
    expect(view.queryByTestId("shell-avatar-button")).toBeNull();
    expect(view.getByTestId("shell-top-bar")).toBeTruthy();
    expect(view.getByTestId("slot")).toBeTruthy();
  });

  it("the gear is on a root bar only in the mode, and opens the general settings", () => {
    window.sessionStorage.setItem(ADMIN_FRAME_STORAGE_KEY, "1");
    const view = frame("/cameras");
    fireEvent.click(view.getByTestId("shell-admin-settings"));
    expect(routerCalls().some((c) => c.kind === "push" && c.target === "/general-settings")).toBe(true);
  });

  it("no gear on an inner screen", () => {
    window.sessionStorage.setItem(ADMIN_FRAME_STORAGE_KEY, "1");
    expect(frame("/settings/cameras").queryByTestId("shell-admin-settings")).toBeNull();
  });
});

describe("the rail and sheet in the admin frame", () => {
  function layout(): ReturnType<typeof mountScreen> {
    setTestPathname("/cameras");
    setTestViewport(IPAD_LANDSCAPE);
    return mountScreen(
      React.createElement(ShellLayout, null, React.createElement("div", { "data-testid": "slot" }, "slot")),
      { pathname: "/cameras" },
    );
  }
  it("a wide window outside the mode draws the rail", () => {
    expect(layout().container.querySelector('[data-testid="shell-rail"]')).not.toBeNull();
  });
  it("a wide window in the mode draws no rail, and an open sheet is not drawn", () => {
    window.sessionStorage.setItem(ADMIN_FRAME_STORAGE_KEY, "1");
    useAppStore.getState().openShellSheet("full");
    const view = layout();
    expect(view.container.querySelector('[data-testid="shell-rail"]')).toBeNull();
    expect(view.queryByTestId("shell-sheet")).toBeNull();
    expect(view.getByTestId("slot")).toBeTruthy();
  });
});

describe("shell rows", () => {
  it("keep the hub switch and sign-out outside the mode", () => {
    expect(shellRows()).toEqual(expect.arrayContaining(["switch-server", "sign-out"]));
  });
  it("drop them in the mode, and keep the rest", () => {
    const rows = shellRows({ adminFrame: true });
    expect(rows).not.toContain("switch-server");
    expect(rows).not.toContain("sign-out");
    expect(rows).toEqual(expect.arrayContaining(["general-settings", "account"]));
  });
});

describe("settings in the admin frame", () => {
  it("the copy-from-other-hub rows are gated by the mode (wiring: a mount would need several saved hubs)", () => {
    const src = readFileSync(
      path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "screens", "settings", "SettingsLevelsSection.tsx"),
      "utf8",
    );
    expect(src).toMatch(/isAdminFrame\(\) \? \[\] : copySourceHubs\(/);
  });
});
