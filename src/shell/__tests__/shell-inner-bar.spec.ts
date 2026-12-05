/**
 * @vitest-environment jsdom
 *
 * An inner screen under the frame (planning#956): the shell bar stays the same constant bar; the
 * screen's ‹ Back · title · actions are ITS OWN toolbar (`ScreenHeader` draws `ScreenToolbar`
 * in the page). Back is the model's: a pop, or the owning root from a cold deep link.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent } from "@testing-library/react";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";

import { useAppStore } from "../../apps/app-store.js";
import { ScreenHeader } from "../../components/ScreenHeader.js";
import { Plus } from "../../lib/icons.js";
import { mountScreen } from "../../testing/mount.js";
import {
  resetRouterStub,
  routerCalls,
  setTestCanGoBack,
  setTestPathname,
} from "../../testing/native-stubs/expo-router.js";
import { ShellFrame } from "../ShellFrame.js";
import { useShellHeaderStore } from "../shell-header-store.js";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (name === "__tests__") return [];
    return statSync(full).isDirectory() ? walk(full) : full.endsWith(".tsx") ? [full] : [];
  });
}

vi.mock("../../connection/ConnectionProvider.js", async () =>
  (await import("../../testing/connection-stub.js")).connectionStubModule(),
);

function screen(
  pathname: string,
  props: React.ComponentProps<typeof ScreenHeader> = {},
): ReturnType<typeof mountScreen> {
  setTestPathname(pathname);
  return mountScreen(
    React.createElement(
      ShellFrame,
      null,
      React.createElement(ScreenHeader, props),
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

describe("an inner screen under the frame", () => {
  it("keeps the constant shell bar and draws Back, the title and no avatar in the page toolbar", () => {
    const view = screen("/settings/cameras", { title: "Manage cameras", onBack: vi.fn() });
    expect(view.getByTestId("shell-top-bar").textContent).not.toContain("Manage cameras");
    const bar = view.getByTestId("screen-toolbar");
    expect(bar.textContent).toContain("Manage cameras");
    expect(view.getByTestId("toolbar-back")).toBeTruthy();
    expect(bar.querySelector('[data-testid="shell-avatar-button"]')).toBeNull();
    expect(view.queryByTestId("header-menu-button")).toBeNull();
  });

  it("Back is the chevron alone: no visible Back text, but a Back accessible name", () => {
    const view = screen("/settings/cameras", { title: "Manage cameras", onBack: vi.fn() });
    const back = view.getByTestId("toolbar-back");
    expect(back.textContent).toBe("");
    expect(back.getAttribute("aria-label")).toBe("Back");
    expect(view.getByTestId("screen-toolbar").textContent).toBe("Manage cameras");
  });

  it("the title is drawn once: in the toolbar, not in the shell bar", () => {
    const view = screen("/settings/cameras", { title: "Manage cameras", onBack: vi.fn() });
    expect(view.getAllByText("Manage cameras")).toHaveLength(1);
  });

  it("claims nothing in the shell bar", () => {
    screen("/settings/cameras", { title: "Manage cameras", onBack: vi.fn() });
    expect(useShellHeaderStore.getState().owners).toHaveLength(0);
  });

  it("Back honours the screen's own onBack", () => {
    const onBack = vi.fn();
    const view = screen("/settings/cameras", { title: "T", onBack });
    fireEvent.click(view.getByTestId("toolbar-back"));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(routerCalls()).toEqual([]);
  });

  it("without an onBack, Back pops, or lands on the owning root from a cold deep link", () => {
    const warm = screen("/settings/cameras", { title: "T" });
    fireEvent.click(warm.getByTestId("toolbar-back"));
    expect(routerCalls().map((c) => c.kind)).toEqual(["back"]);
    cleanup();
    const cold = screen("/settings/cameras", { title: "T" });
    setTestCanGoBack(false);
    fireEvent.click(cold.getByTestId("toolbar-back"));
    expect(routerCalls()).toContainEqual({ kind: "replace", target: "/settings" });
  });

  it("a cold deep link to /account (no history): Back replaces to the owner root", () => {
    const view = screen("/account", { title: "Account" });
    setTestCanGoBack(false);
    fireEvent.click(view.getByTestId("toolbar-back"));
    expect(routerCalls()).toEqual([{ kind: "replace", target: "/cameras" }]);
  });

  it("no inner screen overrides Back with a plain router.back() (it would beat the cold-link landing)", () => {
    const offenders = walk(path.join(SRC, "screens")).filter((f) =>
      /ScreenHeader[^\n]*onBack=\{\(\) => router\.back\(\)\}|<EditorScroll[^\n]*onBack=\{\(\) => router\.back\(\)\}/.test(
        readFileSync(f, "utf8"),
      ),
    );
    expect(offenders.map((f) => path.relative(SRC, f))).toEqual([]);
  });

  it("maps the screen's actions and right into the toolbar", () => {
    const onPress = vi.fn();
    const view = screen("/settings/cameras", {
      title: "T",
      actions: [{ id: "add", icon: Plus, label: "Add", onPress, testID: "act-add" }],
      right: React.createElement("span", { "data-testid": "right-bit" }, "r"),
    });
    fireEvent.click(view.getByTestId("act-add"));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(view.getByTestId("screen-toolbar").contains(view.getByTestId("right-bit"))).toBe(true);
  });

  it("the shell bar is drawn on an inner screen that declares nothing", () => {
    setTestPathname("/settings/cameras");
    const view = mountScreen(
      React.createElement(ShellFrame, null, React.createElement("div", null, "x")),
      { pathname: "/settings/cameras" },
    );
    expect(view.getByTestId("shell-top-bar")).toBeTruthy();
    expect(view.queryByTestId("screen-toolbar")).toBeNull();
  });

  it("General settings and Account carry no bottom bar; another inner screen does", () => {
    for (const p of ["/general-settings", "/account"]) {
      const v = screen(p, { title: "T" });
      expect(v.getByTestId("shell-top-bar"), p).toBeTruthy();
      expect(v.queryByTestId("bottom-nav"), p).toBeNull();
      cleanup();
      useShellHeaderStore.setState({ owners: [] });
    }
    expect(screen("/settings/cameras", { title: "T" }).queryByTestId("bottom-nav")).not.toBeNull();
  });
});

describe("ScreenHeader off the frame's routes", () => {
  it("draws the same toolbar on a legacy route and claims nothing", () => {
    const view = screen("/plugin/page", { title: "Search", onBack: vi.fn() });
    expect(view.getByTestId("toolbar-back")).toBeTruthy();
    expect(useShellHeaderStore.getState().owners).toHaveLength(0);
  });

  it("draws it on a picture route too", () => {
    const view = screen("/grid/adhoc", { title: "Front door", onBack: vi.fn() });
    expect(view.getByTestId("toolbar-back")).toBeTruthy();
    expect(useShellHeaderStore.getState().owners).toHaveLength(0);
  });
});
