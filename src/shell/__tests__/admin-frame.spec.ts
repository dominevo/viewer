/**
 * @vitest-environment jsdom
 */
/**
 * The admin frame flag (planning#1055): on only for a page that is framed AND opened with
 * `?frame=admin`; decided once, held in memory, never stored.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { setTestPlatform } from "../../testing/platform-control.js";
import { resolveAdminFrame } from "../admin-frame.js";

describe("resolveAdminFrame", () => {
  it("framed with frame=admin: on", () => {
    expect(resolveAdminFrame({ search: "?frame=admin", framed: true })).toBe(true);
  });
  it("a top-level page with the param: off (a plain tab is never the frame)", () => {
    expect(resolveAdminFrame({ search: "?frame=admin", framed: false })).toBe(false);
  });
  it("framed without the param: off", () => {
    expect(resolveAdminFrame({ search: "", framed: true })).toBe(false);
  });
  it("any other value is ignored", () => {
    for (const search of ["?frame=1", "?frame=ADMIN", "?frame=", "?frame=admin2", "?other=admin"]) {
      expect(resolveAdminFrame({ search, framed: true }), search).toBe(false);
    }
  });
});

let bootCount = 0;
type TopKind = "self" | "other" | "throws";

/** A fresh evaluation of the module, as a page boot would run it, with this page's URL and framing. */
async function bootWith(search: string, top: TopKind): Promise<typeof import("../admin-frame.js")> {
  Object.defineProperty(window, "location", { configurable: true, value: { search } });
  Object.defineProperty(window, "top", {
    configurable: true,
    get: () => {
      if (top === "throws") throw new Error("cross-origin");
      return top === "self" ? window.self : {};
    },
  });
  setTestPlatform("web");
  return import(/* @vite-ignore */ `../admin-frame.js?boot${bootCount++}`);
}

describe("isAdminFrame (decided when the module loads)", () => {
  const originalLocation = Object.getOwnPropertyDescriptor(window, "location");
  const originalTop = Object.getOwnPropertyDescriptor(window, "top");
  afterEach(() => {
    if (originalLocation) Object.defineProperty(window, "location", originalLocation);
    if (originalTop) Object.defineProperty(window, "top", originalTop);
    window.sessionStorage.clear();
  });

  it("framed with ?frame=admin: on", async () => {
    expect((await bootWith("?frame=admin", "other")).isAdminFrame()).toBe(true);
  });
  it("a top-level page with the param: off, even with a stale storage key", async () => {
    window.sessionStorage.setItem("v2.adminFrame", "1");
    expect((await bootWith("?frame=admin", "self")).isAdminFrame()).toBe(false);
  });
  it("framed without the param: off", async () => {
    expect((await bootWith("", "other")).isAdminFrame()).toBe(false);
  });
  it("a top window that refuses access counts as framed", async () => {
    expect((await bootWith("?frame=admin", "throws")).isAdminFrame()).toBe(true);
  });
  it("keeps the answer when a redirect later drops the query", async () => {
    const mod = await bootWith("?frame=admin", "other");
    Object.defineProperty(window, "location", { configurable: true, value: { search: "" } });
    expect(mod.isAdminFrame()).toBe(true);
  });
  it("writes nothing to storage", async () => {
    await bootWith("?frame=admin", "other");
    expect(window.sessionStorage.length).toBe(0);
  });
});

describe("the root layout", () => {
  it("imports the module before any route can redirect", () => {
    const layout = readFileSync(join(process.cwd(), "app", "_layout.tsx"), "utf8");
    const mod = layout.indexOf('import "../src/shell/admin-frame"');
    expect(mod).toBeGreaterThan(-1);
    expect(mod).toBeLessThan(layout.indexOf('from "expo-router"'));
  });
});
