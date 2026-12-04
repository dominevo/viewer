/**
 * @vitest-environment jsdom
 *
 * The frame's top bar of a tab root (planning#915, step 3): the title of the tab, the avatar
 * and the bell; the bell is the Viewer's root action, lit on /notifications; the tab navigator
 * no longer draws a bar of its own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";

import { useAppStore } from "../../apps/app-store.js";
import { mountScreen } from "../../testing/mount.js";
import {
  resetRouterStub,
  routerCalls,
  setTestPathname,
} from "../../testing/native-stubs/expo-router.js";
import { ShellFrame } from "../ShellFrame.js";
import { useShellHeaderStore } from "../shell-header-store.js";

vi.mock("../../connection/ConnectionProvider.js", async () =>
  (await import("../../testing/connection-stub.js")).connectionStubModule(),
);

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function frame(pathname: string): ReturnType<typeof mountScreen> {
  setTestPathname(pathname);
  return mountScreen(
    React.createElement(
      ShellFrame,
      null,
      React.createElement("div", { "data-testid": "slot" }, "slot"),
    ),
    { pathname },
  );
}

beforeEach(() => {
  resetRouterStub();
  useAppStore.getState().closeShellSheet();
  useShellHeaderStore.setState({ owners: [] });
});
afterEach(cleanup);

describe("shell top bar", () => {
  it("at /grids it names the tab and carries the avatar and the bell", () => {
    const view = frame("/grids");
    expect(view.getByTestId("shell-top-bar").textContent).toContain("Grids");
    expect(view.getByTestId("shell-avatar-button")).toBeTruthy();
    expect(view.getByTestId("shell-top-bar-bell")).toBeTruthy();
    expect(view.getByTestId("slot")).toBeTruthy();
  });

  it("names the index route after Cameras", () => {
    expect(frame("/").getByTestId("shell-top-bar").textContent).toContain("Cameras");
  });

  it("the avatar opens the shell sheet", () => {
    const view = frame("/cameras");
    fireEvent.click(view.getByTestId("shell-avatar-button"));
    expect(useAppStore.getState().shellSheet).toBe("full");
  });

  it("the bell opens the notifications root", () => {
    const view = frame("/cameras");
    fireEvent.click(view.getByTestId("shell-top-bar-bell"));
    expect(routerCalls()).toContainEqual({ kind: "navigate", target: "/notifications" });
  });

  it("a tap on the bell while on /notifications navigates nowhere (no duplicate)", () => {
    const view = frame("/notifications");
    fireEvent.click(view.getByTestId("shell-top-bar-bell"));
    expect(routerCalls()).not.toContainEqual({ kind: "navigate", target: "/notifications" });
  });

  it("at /notifications the bell is active, elsewhere it is not", () => {
    const on = frame("/notifications");
    expect(on.getByTestId("shell-top-bar-bell").style.backgroundColor).not.toBe("");
    cleanup();
    const off = frame("/cameras");
    expect(off.getByTestId("shell-top-bar-bell").style.backgroundColor).toBe("");
  });

  it("draws no bar below a root for a screen that declares no header (it keeps its own)", () => {
    expect(frame("/settings/cameras").queryByTestId("shell-top-bar")).toBeNull();
  });
});

describe("the overlays", () => {
  it("render after the top bar, as siblings of the frame, never inside the slot", () => {
    setTestPathname("/cameras");
    const view = mountScreen(
      React.createElement(
        ShellFrame,
        {
          overlays: React.createElement("div", { "data-testid": "overlay" }, "o"),
          children: React.createElement("div", { "data-testid": "slot" }, "slot"),
        },
      ),
      { pathname: "/cameras" },
    );
    const bar = view.getByTestId("shell-top-bar");
    const slot = view.getByTestId("slot");
    const overlay = view.getByTestId("overlay");
    expect(slot.contains(overlay)).toBe(false);
    expect(overlay.parentElement?.contains(bar)).toBe(true);
    expect(
      bar.compareDocumentPosition(overlay) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("the layout hands every overlay host to the shell, not to the navigator's slot", () => {
    const layout = readFileSync(path.join(SRC, "..", "app/(app)/_layout.tsx"), "utf8");
    const from = layout.indexOf("overlays={");
    const overlays = layout.slice(from, layout.indexOf("<Stack", from));
    for (const host of ["OnDemandPlayerHost", "DeviceCardSheetHost", "AppHost", "HubConnectionOverlay", "FirstConnectOverlay"]) {
      expect(overlays, host).toContain(`<${host}`);
    }
  });
});

describe("the tab navigator", () => {
  it("no longer imports or draws the home bar", () => {
    const tabs = readFileSync(path.join(SRC, "navigation/TabsNavigator.tsx"), "utf8");
    expect(tabs).not.toMatch(/HomeBar/);
  });
});
