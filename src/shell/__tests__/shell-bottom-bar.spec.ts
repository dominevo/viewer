/**
 * @vitest-environment jsdom
 *
 * The frame owns the bottom bar (planning#915, step 4): it is a child of the frame, not of the
 * tab navigator; it shows on exactly the routes the tab navigator's bar showed on; a press
 * follows the frame's tab-press model.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";

import { deliverLayoutTo } from "../../testing/layout-control.js";
import { setTestPlatform } from "../../testing/platform-control.js";
import { useAppStore } from "../../apps/app-store.js";
import { mountScreen } from "../../testing/mount.js";
import {
  resetRouterStub,
  routerCalls,
  setTestPathname,
} from "../../testing/native-stubs/expo-router.js";
import {
  resetTabsStub,
  setTestFocusedTab,
  tabSwitchCalls,
} from "../../testing/native-stubs/expo-router-ui.js";
import { TabsSwitchBridge } from "../../navigation/TabsSwitchBridge.js";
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
      React.createElement(TabsSwitchBridge),
      React.createElement("div", { "data-testid": "slot" }, "slot"),
    ),
    { pathname },
  );
}

/**
 * Where the bottom bar shows: the tab roots, and (planning#956) every inner screen the shell bar
 * covers, since that bar is now constant and no screen has to declare one first.
 */
const OLD_PREDICATE: Readonly<Record<string, boolean>> = {
  "/": true,
  "/cameras": true,
  "/events": true,
  "/wall": true,
  "/alerts": true,
  "/alerts/1": true,
  "/notifications": true,
  "/settings": true,
  "/settings/cameras": true,
  "/rule/new": true,
  "/camera/1": false,
  "/grid/1": false,
  "/media": false,
};

function pressWall(view: ReturnType<typeof mountScreen>): void {
  const [entry] = within(view.getByTestId("bottom-nav")).getAllByText("Wall");
  if (entry === undefined) throw new Error("no Grids entry in the bar");
  fireEvent.click(entry);
}

beforeEach(() => {
  resetRouterStub();
  resetTabsStub();
  useAppStore.getState().closeShellSheet();
  useShellHeaderStore.setState({ owners: [] });
});
afterEach(cleanup);

describe("the bottom bar belongs to the frame", () => {
  it("is a child of the frame, drawn after the slot", () => {
    const view = frame("/cameras");
    const bar = view.getByTestId("bottom-nav");
    const slot = view.getByTestId("slot");
    expect(slot.contains(bar)).toBe(false);
    expect(slot.parentElement?.parentElement?.contains(bar)).toBe(true);
    expect(
      slot.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("the tab navigator draws no bar and the frame is the only place that mounts one off the camera", () => {
    expect(readFileSync(path.join(SRC, "navigation/TabsNavigator.tsx"), "utf8")).not.toMatch(
      /BottomNavBar|<TabTrigger name=\{item/,
    );
    expect(readFileSync(path.join(SRC, "shell/ShellFrame.tsx"), "utf8")).toMatch(/<ShellBottomBar/);
  });

  it.each(Object.entries(OLD_PREDICATE))("%s shows the bar: %s", (route, shown) => {
    const view = frame(route);
    expect(view.queryByTestId("bottom-nav") !== null).toBe(shown);
  });
});

describe("the bar of one camera's alerts", () => {
  /** What stands beside the entries row: the Activity block, which keeps its padding when it is empty. */
  const besideEntries = (route: string): number => {
    const view = frame(route);
    const row = view.getByTestId("bottom-nav-label-probe").parentElement;
    const count = (row?.parentElement?.childElementCount ?? 0) - 1;
    cleanup();
    return count;
  };

  it("has nothing beside its entries, like the list it opens from; other inner pages keep the block", () => {
    expect(besideEntries("/alerts/1")).toBe(besideEntries("/alerts"));
    expect(besideEntries("/rule/new")).toBe(besideEntries("/alerts") + 1);
  });
});

describe("five entries fit the bar (planning#1504)", () => {
  it("gives each label the width it was measured at, not a fifth of the row", () => {
    const view = frame("/alerts");
    const probe = view.getByTestId("bottom-nav-label-probe");
    const widths = [55.4, 20.2, 36.4, 27.8, 61.2];
    const labels = [...probe.querySelectorAll("*")].filter((node) => node.children.length === 0);
    expect(labels).toHaveLength(widths.length);
    labels.forEach((node, i) => deliverLayoutTo(node, { width: widths[i] ?? 0, height: 12 }));
    const row = probe.parentElement;
    if (row === null) throw new Error("the probe is drawn in the entries row");
    deliverLayoutTo(row, { width: 302, height: 52 });
    const entry = (label: string): number => {
      const text = [...row.querySelectorAll("*")].find((node) => node.children.length === 0 && node.textContent === label && !probe.contains(node));
      let node: Element | null = text ?? null;
      while (node !== null && node.parentElement !== row) node = node.parentElement;
      if (node === null) throw new Error(`no entry ${label}`);
      return Number.parseFloat(getComputedStyle(node).flexGrow);
    };
    expect(entry("Settings")).toBeCloseTo(73.2, 1);
    expect(entry("Wall")).toBeLessThan(302 / 5);
  });
});

describe("a press on the bar", () => {
  it("on a non-active tab switches to it through the tab navigator", () => {
    const view = frame("/cameras");
    pressWall(view);
    expect(tabSwitchCalls()).toEqual(["wall"]);
    expect(routerCalls().filter((c) => c.kind === "dismissTo")).toEqual([]);
  });

  it("on the active tab at its root does nothing", () => {
    const view = frame("/wall");
    pressWall(view);
    expect(tabSwitchCalls()).toEqual([]);
    expect(routerCalls().filter((c) => c.kind === "dismissTo")).toEqual([]);
  });

  it("a tab the navigator already focuses is not switched again", () => {
    setTestFocusedTab("wall");
    const view = frame("/notifications");
    pressWall(view);
    expect(tabSwitchCalls()).toEqual([]);
  });
});

describe("an entry is a real link on the web", () => {
  beforeEach(() => setTestPlatform("web"));
  afterEach(() => setTestPlatform("ios"));
  function entryLink(view: ReturnType<typeof mountScreen>): HTMLAnchorElement {
    const link = within(view.getByTestId("bottom-nav"))
      .getAllByText("Wall")[0]
      ?.closest("a");
    if (link == null) throw new Error("the Wall entry is not an anchor");
    return link;
  }

  it("carries the entry's route as its href", () => {
    expect(entryLink(frame("/cameras")).getAttribute("href")).toBe("/wall");
  });

  it("a plain click is claimed: in-app switch, default prevented", () => {
    const view = frame("/cameras");
    const notPrevented = fireEvent.click(entryLink(view));
    expect(notPrevented).toBe(false);
    expect(tabSwitchCalls()).toEqual(["wall"]);
  });

  it.each([["metaKey"], ["ctrlKey"], ["shiftKey"]])(
    "a click with %s is left to the browser",
    (key) => {
      const view = frame("/cameras");
      const notPrevented = fireEvent.click(entryLink(view), { [key]: true });
      expect(notPrevented).toBe(true);
      expect(tabSwitchCalls()).toEqual([]);
      expect(routerCalls()).toEqual([]);
    },
  );
});

describe("the press model off a root", () => {
  it("the active tab on /settings/cameras pops to the tab's root", async () => {
    const { pressBarItem } = await import("../ShellBottomBar.js");
    const { routeItems } = await import("../../navigation/nav-items.js");
    const settings = routeItems.find((i) => i.name === "settings");
    if (settings === undefined) throw new Error("no settings entry");
    const dismissed: unknown[] = [];
    pressBarItem(settings, {
      pathname: "/settings/cameras",
      switcher: (name) => dismissed.push(`switch:${name}`),
      dismissTo: (href) => dismissed.push(href),
    });
    expect(dismissed).toEqual(["/settings"]);
  });

  it("another tab from /settings/cameras goes there by dismissTo, not by the hidden tab switch", async () => {
    const { pressBarItem } = await import("../ShellBottomBar.js");
    const { routeItems } = await import("../../navigation/nav-items.js");
    const wall = routeItems.find((i) => i.name === "wall");
    if (wall === undefined) throw new Error("no wall entry");
    const calls: unknown[] = [];
    pressBarItem(wall, {
      pathname: "/settings/cameras",
      switcher: (name) => calls.push(`switch:${name}`),
      dismissTo: (href) => calls.push(href),
    });
    expect(calls).toEqual(["/wall"]);
  });
});
