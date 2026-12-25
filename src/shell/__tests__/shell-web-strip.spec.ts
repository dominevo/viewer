/**
 * @vitest-environment jsdom
 *
 * Planning#915 S7: the shell frame draws the web strip (avatar where no rail, Back, name, route
 * badge, Refresh) over every web app at every width and platform — exactly once — and the app
 * host no longer mounts a strip of its own. A web app wears no bottom bar.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";

import { useAppStore } from "../../apps/app-store.js";
import { frameController } from "../../apps/frame-controller.js";
import { useWebStripStore } from "../../apps/web-strip-store.js";
import { mountScreen } from "../../testing/mount.js";
import { IPAD_LANDSCAPE, setTestViewport } from "../../testing/viewport-control.js";
import { resetRouterStub, setTestPathname } from "../../testing/native-stubs/expo-router.js";
import { ShellFrame } from "../ShellFrame.js";

const env = vi.hoisted(() => ({ rail: true }));

vi.mock("../../connection/ConnectionProvider.js", async () =>
  (await import("../../testing/connection-stub.js")).connectionStubModule(),
);
vi.mock("../../apps/use-shell.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../apps/use-shell.js")>()),
  useShellRailShown: () => env.rail,
}));
vi.mock("../../data/use-apps.js", () => ({
  useAppCatalog: () => ({
    refetch: () => undefined,
    catalog: {
      status: "answered",
      apps: [
        { addonId: "addon-admin", app: { id: "admin", label: { key: "apps.admin", fallback: "Admin" }, entry: { kind: "web", path: "" } } },
        { addonId: "addon-media", app: { id: "media", label: { key: "apps.media", fallback: "Media" }, entry: { kind: "rn-plugin", version: "1" } } },
      ],
    },
  }),
}));
vi.mock("../../apps/ShellAppTile.js", () => ({
  ShellAppTile: () => React.createElement("div", { "data-testid": "shell-app-tile" }),
}));

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function frame(): ReturnType<typeof mountScreen> {
  setTestPathname("/cameras");
  return mountScreen(React.createElement(ShellFrame, null, React.createElement("div", { "data-testid": "slot" }, "slot")), {
    pathname: "/cameras",
  });
}

beforeEach(() => {
  resetRouterStub();
  // A desktop-wide window: the strip's ⋯ (About this app) is always there, so Refresh needs the room to stay inline.
  setTestViewport(IPAD_LANDSCAPE);
  env.rail = true;
  useWebStripStore.setState({ reloadable: true });
  useAppStore.setState({ active: { appId: "admin" } });
});
afterEach(() => {
  cleanup();
  useAppStore.setState({ active: { appId: null } });
});

describe("the frame draws the web strip", () => {
  it("on a desktop window: Back, name and the ⋯ menu, once, with no avatar (the rail has it)", () => {
    const view = frame();
    expect(view.getAllByTestId("shell-strip")).toHaveLength(1);
    expect(view.getAllByTestId("app-strip-back")).toHaveLength(1);
    expect(view.getAllByTestId("shell-strip-overflow")).toHaveLength(1);
    expect(view.queryByTestId("app-strip-reload")).toBeNull();
    expect(view.getByText("Admin")).toBeTruthy();
    expect(view.queryByTestId("shell-app-tile")).toBeNull();
    expect(view.queryByTestId("shell-top-bar")).toBeNull();
  });

  it("on a phone: once, with the avatar", () => {
    env.rail = false;
    const view = frame();
    expect(view.getAllByTestId("shell-strip")).toHaveLength(1);
    expect(view.getAllByTestId("shell-app-tile")).toHaveLength(1);
  });

  it("a plugin app wears it too", () => {
    useAppStore.setState({ active: { appId: "media" } });
    const view = frame();
    expect(view.getAllByTestId("shell-strip")).toHaveLength(1);
    expect(view.getByText("Media")).toBeTruthy();
  });

  it("Refresh, in the ⋯ menu, reloads the framed app through the controller; absent when it cannot reload", async () => {
    const reload = vi.fn();
    const release = frameController.attachReload(reload);
    const view = frame();
    fireEvent.click(view.getByTestId("shell-strip-overflow"));
    fireEvent.click(await screen.findByTestId("app-strip-reload"));
    expect(reload).toHaveBeenCalledTimes(1);
    release();
    cleanup();
    useWebStripStore.setState({ reloadable: false });
    fireEvent.click(frame().getByTestId("shell-strip-overflow"));
    expect(await screen.findByTestId("app-strip-about")).toBeTruthy();
    expect(screen.queryByTestId("app-strip-reload")).toBeNull();
  });

  it("no bottom bar for an active web app, at any width", () => {
    expect(frame().queryByTestId("bottom-nav")).toBeNull();
    cleanup();
    env.rail = false;
    expect(frame().queryByTestId("bottom-nav")).toBeNull();
  });

  it("the Viewer wears no strip and keeps its bottom bar", () => {
    useAppStore.setState({ active: { appId: null } });
    const view = frame();
    expect(view.queryByTestId("shell-strip")).toBeNull();
    expect(view.getByTestId("bottom-nav")).toBeTruthy();
  });
});

describe("the app host mounts no strip of its own", () => {
  it.each(["apps/EmbeddedApp.tsx", "plugins/PluginAppFrame.tsx", "apps/AppHost.tsx"])("%s", (file) => {
    expect(readFileSync(path.join(SRC, file), "utf8")).not.toMatch(/<ShellStrip|shellStripHeight/);
  });
});
