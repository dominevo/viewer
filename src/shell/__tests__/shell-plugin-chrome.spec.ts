/**
 * @vitest-environment jsdom
 *
 * Planning#908 kit 2 / planning#956: a plugin app always wears the one shell bar (the frame's
 * strip); only a plugin that asked for the whole window goes without. A header claim never
 * changes it. The bottom tab bar stays away.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent } from "@testing-library/react";
import React from "react";

import { useAppStore } from "../../apps/app-store.js";
import { frameController } from "../../apps/frame-controller.js";
import { useWebStripStore } from "../../apps/web-strip-store.js";
import { mountScreen } from "../../testing/mount.js";
import { resetRouterStub, setTestPathname } from "../../testing/native-stubs/expo-router.js";
import { ShellFrame } from "../ShellFrame.js";
import { PLUGIN_IMMERSIVE_PREFIX } from "../../plugins/plugin-chrome.js";
import { useShellHeaderStore } from "../shell-header-store.js";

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
vi.mock("../../apps/ShellAvatarButton.js", () => ({
  ShellAvatarButton: () => React.createElement("div", { "data-testid": "shell-avatar-button" }),
}));

function frame(): ReturnType<typeof mountScreen> {
  setTestPathname("/cameras");
  return mountScreen(React.createElement(ShellFrame, null, React.createElement("div", { "data-testid": "slot" }, "slot")), {
    pathname: "/cameras",
  });
}

beforeEach(() => {
  resetRouterStub();
  env.rail = true;
  useWebStripStore.setState({ reloadable: true });
});
afterEach(() => {
  cleanup();
  useAppStore.setState({ active: { appId: null }, immersiveOwners: [] });
  useShellHeaderStore.setState({ owners: [] });
});


beforeEach(() => {
  useShellHeaderStore.setState({ owners: [] });
  useAppStore.setState({ active: { appId: "media" }, immersiveOwners: [] });
});

describe("a plugin app in the shell frame", () => {
  it("that declares nothing keeps the strip", () => {
    const view = frame();
    expect(view.getAllByTestId("shell-strip")).toHaveLength(1);
  });

  it.each([
    ["root", false],
    ["inner", false],
    ["inner", true],
  ] as const)("a claimed %s header (overlay %s) does not take the strip away", (form, overlay) => {
    useShellHeaderStore.getState().claim("plugin", { form, title: "Movie", overlay });
    const view = frame();
    expect(view.getAllByTestId("shell-strip")).toHaveLength(1);
    expect(view.queryByTestId("bottom-nav")).toBeNull();
  });

  it("that asked for the whole window gets no strip, but a Viewer screen's immersive owner does not count", () => {
    useAppStore.setState({ immersiveOwners: ["grid-wall"] });
    expect(frame().getAllByTestId("shell-strip")).toHaveLength(1);
    cleanup();
    useAppStore.setState({ immersiveOwners: [`${PLUGIN_IMMERSIVE_PREFIX}x`] });
    expect(frame().queryByTestId("shell-strip")).toBeNull();
  });

  it("a Viewer screen's own header claim (no form) is not a plugin's: the strip stays", () => {
    useShellHeaderStore.getState().claim("viewer-screen", { title: "Cameras" });
    expect(frame().getAllByTestId("shell-strip")).toHaveLength(1);
  });

  it("a framed web app keeps its strip whatever is claimed", () => {
    useAppStore.setState({ active: { appId: "admin" } });
    useShellHeaderStore.getState().claim("plugin", { form: "inner", title: "x" });
    expect(frame().getAllByTestId("shell-strip")).toHaveLength(1);
  });
});
