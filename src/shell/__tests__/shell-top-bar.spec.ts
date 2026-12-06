/**
 * @vitest-environment jsdom
 *
 * The shell's top bar (planning#915, planning#956): ONE constant bar that names the current app,
 * with the avatar and the bell, on every route the frame covers. A screen never retitles it; the
 * section's own title is the page's toolbar. The bell is the Viewer's root action, lit on
 * /notifications; the tab navigator no longer draws a bar of its own.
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
vi.mock("../../data/use-apps.js", () => ({
  useAppCatalog: () => ({
    refetch: () => undefined,
    catalog: {
      status: "answered",
      apps: [
        { addonId: "addon-viewer", app: { id: "viewer", label: { key: "apps.viewer", fallback: "Dominevo" }, entry: { kind: "web", path: "/viewer/dominevo" } } },
        { addonId: "addon-media", app: { id: "media", label: { key: "apps.media", fallback: "Media" }, entry: { kind: "native", route: "/media" } } },
      ],
    },
  }),
}));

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

describe("shell top bar: ONE bar per screen (planning#964)", () => {
  it("a section root: [avatar] Title, one heading, no second toolbar row", () => {
    const view = frame("/grids");
    const bar = view.getByTestId("shell-top-bar");
    expect(bar.textContent).toContain("Grids");
    expect(bar.textContent).not.toContain("Dominevo");
    expect(bar.contains(view.getByTestId("shell-avatar-button"))).toBe(true);
    expect(view.queryByTestId("screen-toolbar")).toBeNull();
    expect(view.container.querySelectorAll('[role="heading"]')).toHaveLength(1);
    expect(view.getByTestId("slot")).toBeTruthy();
  });

  it("there is no bell anywhere: not on a root, not on /notifications, not in media", () => {
    for (const p of ["/cameras", "/grids", "/notifications", "/media", "/settings/cameras"]) {
      const view = frame(p);
      expect(view.queryByTestId("shell-top-bar-bell"), p).toBeNull();
      expect(view.container.querySelector('[aria-label="Notifications"]'), p).toBeNull();
      cleanup();
    }
  });

  it("a screen's declared title, Back and actions land in the bar, and no toolbar row is drawn", () => {
    useShellHeaderStore.getState().claim("x", { title: "Custom title" });
    const view = frame("/settings/cameras");
    const bar = view.getByTestId("shell-top-bar");
    expect(bar.textContent).toContain("Custom title");
    expect(bar.contains(view.getByTestId("shell-back"))).toBe(true);
    expect(view.queryByTestId("screen-toolbar")).toBeNull();
    expect(bar.querySelector('[data-testid="shell-avatar-button"]')).toBeNull();
  });

  it("an inner screen with no declared title is title-less: no heading", () => {
    const view = frame("/settings/cameras");
    expect(view.getByTestId("shell-top-bar").querySelector('[role="heading"]')).toBeNull();
  });

  it("the Media app's root is the same one bar, titled by the section", () => {
    const view = frame("/media");
    expect(view.getByTestId("shell-top-bar")).toBeTruthy();
    expect(view.queryByTestId("screen-toolbar")).toBeNull();
  });

  it("the avatar opens the shell sheet", () => {
    const view = frame("/cameras");
    fireEvent.click(view.getByTestId("shell-avatar-button"));
    expect(useAppStore.getState().shellSheet).toBe("full");
  });

  it("is drawn below a root too, even for a screen that declares nothing", () => {
    expect(frame("/settings/cameras").getByTestId("shell-top-bar")).toBeTruthy();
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
