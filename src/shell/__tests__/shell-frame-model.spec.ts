import { describe, expect, it } from "vitest";

import {
  backTarget,
  resolveBack,
  cleanPath,
  frameBars,
  isItemRoot,
  tabPress,
} from "../shell-frame-model.js";
import type { AppNavItem, ShellAppNav } from "../shell-frame-types.js";

const item = (id: string, path: string): AppNavItem => ({
  id,
  path,
  icon: id,
  label: { key: `nav.${id}`, fallback: id },
});

const OWNERS: ReadonlyArray<readonly [string, string]> = [
  ["/camera", "cameras"],
  ["/cameras", "cameras"],
  ["/settings", "settings"],
  ["/rule", "settings"],
  ["/notifications", "notifications"],
];

/** A tiny declaration, independent of the real nav-items list: the model is generic. */
const nav: ShellAppNav = {
  appId: null,
  sections: [
    {
      id: "main",
      label: null,
      items: [item("cameras", "/cameras"), item("settings", "/settings")],
    },
  ],
  hiddenRoots: [item("notifications", "/notifications")],
  ownerOf: (pathname) => {
    const path = cleanPath(pathname);
    return (
      OWNERS.find(
        ([prefix]) => path === prefix || path.startsWith(`${prefix}/`),
      )?.[1] ?? null
    );
  },
};

const bars = (
  pathname: string,
  over: Partial<Parameters<typeof frameBars>[0]> = {},
): ReturnType<typeof frameBars> =>
  frameBars({
    pathname,
    nav,
    active: "viewer",
    immersive: false,
    keyboardOpen: false,
    ...over,
  });

describe("frameBars", () => {
  it("a tab root wears the root top bar and the bottom bar", () => {
    expect(bars("/cameras")).toEqual({ top: "root", bottom: true });
  });
  it("a hidden root (the bell page) is a root too", () => {
    expect(bars("/notifications")).toEqual({ top: "root", bottom: true });
  });
  it("a screen below a root wears the inner top bar and the bottom bar", () => {
    expect(bars("/settings/cameras")).toEqual({ top: "inner", bottom: true });
    expect(bars("/rule/3")).toEqual({ top: "inner", bottom: true });
  });
  it("immersive hides both bars, on any route", () => {
    expect(bars("/camera/1", { immersive: true })).toEqual({
      top: "hidden",
      bottom: false,
    });
    expect(bars("/cameras", { immersive: true })).toEqual({
      top: "hidden",
      bottom: false,
    });
  });
  it("a web app gets the web top bar and no bottom bar", () => {
    expect(bars("/anything", { active: "web" })).toEqual({
      top: "web",
      bottom: false,
    });
  });
  it("legacy chrome (media, an rn-plugin) draws no frame bars", () => {
    expect(bars("/media", { active: "legacy" })).toEqual({
      top: "hidden",
      bottom: false,
    });
  });
  it("a Viewer route no entry owns is left to itself", () => {
    expect(bars("/somewhere-new")).toEqual({ top: "hidden", bottom: false });
  });
  it("the bottom bar steps aside while the keyboard is open, the top bar stays", () => {
    expect(bars("/rule/3", { keyboardOpen: true })).toEqual({
      top: "inner",
      bottom: false,
    });
  });
});

describe("frameBars — screens that carry no bottom bar", () => {
  const hidden: ShellAppNav = {
    ...nav,
    bottomBarHiddenFor: ["/rule"],
  };
  it("an inner route under a declared prefix keeps the inner top bar and loses the bottom bar", () => {
    expect(bars("/rule/3", { nav: hidden })).toEqual({
      top: "inner",
      bottom: false,
    });
    expect(bars("/rule", { nav: hidden })).toEqual({
      top: "inner",
      bottom: false,
    });
  });
  it("a sibling that merely starts with the prefix keeps its bottom bar", () => {
    const other: ShellAppNav = { ...hidden, bottomBarHiddenFor: ["/sett"] };
    expect(bars("/settings/cameras", { nav: other }).bottom).toBe(true);
  });
  it("other routes are unaffected", () => {
    expect(bars("/settings/cameras", { nav: hidden })).toEqual({
      top: "inner",
      bottom: true,
    });
  });
});

describe("frameBars — one decision for the inner bar", () => {
  const pictures: ShellAppNav = {
    ...nav,
    carriesInnerBar: (p) => !cleanPath(p).startsWith("/camera"),
  };
  it("a picture route wears no bar at all, top or bottom", () => {
    expect(bars("/camera/1", { nav: pictures })).toEqual({
      top: "hidden",
      bottom: false,
    });
  });
  it("a route the nav lets carry the bar is still inner, and a root is unaffected", () => {
    expect(bars("/rule/3", { nav: pictures }).top).toBe("inner");
    expect(bars("/cameras", { nav: pictures }).top).toBe("root");
  });
  it("immersive and legacy chrome win over a route that would carry the bar", () => {
    expect(bars("/rule/3", { nav: pictures, immersive: true }).top).toBe("hidden");
    expect(bars("/rule/3", { nav: pictures, active: "legacy" }).top).toBe("hidden");
  });
});

describe("resolveBack", () => {
  it("a screen's own back wins over the model", () => {
    const run = (): void => undefined;
    expect(resolveBack(run, { kind: "pop" })).toEqual({ kind: "custom", run });
  });
  it("auto (or nothing declared) follows the model", () => {
    expect(resolveBack("auto", { kind: "pop" })).toEqual({ kind: "pop" });
    expect(resolveBack(undefined, { kind: "replace", href: "/x" })).toEqual({
      kind: "replace",
      href: "/x",
    });
  });
  it("none draws no back, whatever the model says", () => {
    expect(resolveBack("none", { kind: "pop" })).toEqual({ kind: "none" });
  });
});

describe("isItemRoot", () => {
  it("is exact, tolerant of a query and a trailing slash", () => {
    expect(isItemRoot(nav, "/settings")).toBe(true);
    expect(isItemRoot(nav, "/settings/?tab=1")).toBe(true);
    expect(isItemRoot(nav, "/settings/cameras")).toBe(false);
    expect(isItemRoot(nav, "/camera/1")).toBe(false);
  });
});

describe("tabPress", () => {
  it("at the entry root does nothing", () => {
    expect(tabPress(nav, "/settings", "settings")).toBe("noop");
  });
  it("deeper inside the entry pops to its root", () => {
    expect(tabPress(nav, "/rule/3", "settings")).toBe("popToRoot");
    expect(tabPress(nav, "/camera/1", "cameras")).toBe("popToRoot");
  });
  it("from another entry switches", () => {
    expect(tabPress(nav, "/cameras", "settings")).toBe("switch");
    expect(tabPress(nav, "/rule/3", "cameras")).toBe("switch");
  });
  it("an unknown entry does nothing", () => {
    expect(tabPress(nav, "/cameras", "nope")).toBe("noop");
  });
});

describe("backTarget", () => {
  it("pops when the stack can", () => {
    expect(backTarget(nav, "/rule/3", true)).toEqual({ kind: "pop" });
  });
  it("a cold deep link replaces with the owning root", () => {
    expect(backTarget(nav, "/rule/3", false)).toEqual({
      kind: "replace",
      href: "/settings",
    });
    expect(backTarget(nav, "/camera/1", false)).toEqual({
      kind: "replace",
      href: "/cameras",
    });
  });
  it("at a root, or on an unowned route, there is nowhere to go", () => {
    expect(backTarget(nav, "/settings", false)).toEqual({ kind: "none" });
    expect(backTarget(nav, "/somewhere-new", false)).toEqual({ kind: "none" });
  });
});
