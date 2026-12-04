/**
 * @vitest-environment jsdom
 *
 * The frame's top bar of an inner screen (planning#915, step 5a): ‹ Back · title · actions,
 * the same solid bar as a root's, with no avatar, no ☰ and no bell. The screen declares
 * through `ScreenHeader` (which then draws nothing); the frame decides what Back does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent } from "@testing-library/react";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";

import { useAppStore } from "../../apps/app-store.js";
import { ScreenHeader } from "../../components/ScreenHeader.js";
import { useShellHeader } from "../use-shell-header.js";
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

function Titleless(): null {
  useShellHeader({
    leftActions: [{ id: "left", icon: Plus, label: "Left", testID: "act-left", caption: "17", onPress: vi.fn() }],
    actions: [{ id: "right", icon: Plus, label: "Right", testID: "act-right", onPress: vi.fn() }],
  });
  return null;
}

describe("the title-less inner bar", () => {
  it("draws ‹, the left actions, then the right ones, and no title block", () => {
    setTestPathname("/camera/4");
    const view = mountScreen(
      React.createElement(ShellFrame, null, React.createElement(Titleless)),
      { pathname: "/camera/4" },
    );
    const bar = view.getByTestId("shell-top-bar");
    expect(bar.querySelector('[role="heading"]')).toBeNull();
    const back = view.getByTestId("shell-back");
    const left = view.getByTestId("act-left");
    const right = view.getByTestId("act-right");
    expect(left.textContent).toBe("17");
    const follows = (a: Element, b: Element): boolean =>
      (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(follows(back, left)).toBe(true);
    expect(follows(left, right)).toBe(true);
  });
});

describe("an inner screen under the frame", () => {
  it("wears the shell bar: Back, the declared title, no avatar, no bell, no ☰", () => {
    const view = screen("/settings/cameras", { title: "Manage cameras", onBack: vi.fn() });
    const bar = view.getByTestId("shell-top-bar");
    expect(bar.textContent).toContain("Manage cameras");
    expect(view.getByTestId("shell-back")).toBeTruthy();
    expect(view.queryByTestId("shell-avatar-button")).toBeNull();
    expect(view.queryByTestId("shell-top-bar-bell")).toBeNull();
    expect(view.queryByTestId("header-menu-button")).toBeNull();
  });

  it("Back is the chevron alone: no visible Back text, but a Back accessible name", () => {
    const view = screen("/settings/cameras", { title: "Manage cameras", onBack: vi.fn() });
    const back = view.getByTestId("shell-back");
    expect(back.textContent).toBe("");
    expect(back.getAttribute("aria-label")).toBe("Back");
    expect(view.getByTestId("shell-top-bar").textContent).toBe("Manage cameras");
  });

  it("ScreenHeader itself draws nothing there: one bar, not two", () => {
    const view = screen("/settings/cameras", { title: "Manage cameras", onBack: vi.fn() });
    expect(view.queryByTestId("header-back")).toBeNull();
    expect(view.getAllByText("Manage cameras")).toHaveLength(1);
  });

  it("Back honours the screen's own onBack", () => {
    const onBack = vi.fn();
    const view = screen("/settings/cameras", { title: "T", onBack });
    fireEvent.click(view.getByTestId("shell-back"));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(routerCalls()).toEqual([]);
  });

  it("without an onBack, Back pops, or lands on the owning root from a cold deep link", () => {
    const warm = screen("/settings/cameras", { title: "T" });
    fireEvent.click(warm.getByTestId("shell-back"));
    expect(routerCalls().map((c) => c.kind)).toEqual(["back"]);
    cleanup();
    useShellHeaderStore.setState({ owners: [] });
    const cold = screen("/settings/cameras", { title: "T" });
    setTestCanGoBack(false);
    fireEvent.click(cold.getByTestId("shell-back"));
    expect(routerCalls()).toContainEqual({ kind: "replace", target: "/settings" });
  });

  it("a cold deep link to /account (no history): Back replaces to the owner root", () => {
    const view = screen("/account", { title: "Account" });
    setTestCanGoBack(false);
    fireEvent.click(view.getByTestId("shell-back"));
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

  it("maps the screen's actions and right into the bar", () => {
    const onPress = vi.fn();
    const view = screen("/settings/cameras", {
      title: "T",
      actions: [{ id: "add", icon: Plus, label: "Add", onPress, testID: "act-add" }],
      right: React.createElement("span", { "data-testid": "right-bit" }, "r"),
    });
    fireEvent.click(view.getByTestId("act-add"));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(view.getByTestId("shell-top-bar").contains(view.getByTestId("right-bit"))).toBe(true);
  });

  it("an inner screen that declares nothing gets no frame bar (it keeps its own header)", () => {
    setTestPathname("/settings/cameras");
    const view = mountScreen(
      React.createElement(ShellFrame, null, React.createElement("div", null, "x")),
      { pathname: "/settings/cameras" },
    );
    expect(view.queryByTestId("shell-top-bar")).toBeNull();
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

describe("ScreenHeader where the frame does not draw", () => {
  it("keeps drawing its own bar on a legacy route and claims nothing", () => {
    const view = screen("/media/search", { title: "Search", onBack: vi.fn() });
    expect(view.queryByTestId("shell-top-bar")).toBeNull();
    expect(view.getByTestId("header-back")).toBeTruthy();
    expect(view.queryByTestId("header-menu-button")).toBeNull();
    expect(useShellHeaderStore.getState().owners).toHaveLength(0);
  });

  it("keeps drawing on a picture route (the grid wall is untouched)", () => {
    const view = screen("/grid/adhoc", { title: "Front door", onBack: vi.fn() });
    expect(view.getByTestId("header-back")).toBeTruthy();
    expect(useShellHeaderStore.getState().owners).toHaveLength(0);
  });
});
