/**
 * @vitest-environment jsdom
 */
/**
 * The admin frame flag (planning#1055): on only for a page that is framed AND opened with
 * `?frame=admin`; decided once, held in memory, never stored.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { setTestPlatform } from "../../testing/platform-control.js";
import { isAdminFrame, resolveAdminFrame, setAdminFrameForTest } from "../admin-frame.js";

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

describe("isAdminFrame", () => {
  beforeEach(() => setTestPlatform("web"));
  afterEach(() => {
    setAdminFrameForTest(null);
    window.sessionStorage.clear();
  });
  it("a top-level page is off even when a stale storage key from an earlier build is present", () => {
    window.sessionStorage.setItem("v2.adminFrame", "1");
    setAdminFrameForTest(null);
    expect(isAdminFrame()).toBe(false);
  });
  it("decided once: later reads keep the first answer", () => {
    setAdminFrameForTest(true);
    expect(isAdminFrame()).toBe(true);
  });
  it("writes nothing to storage", () => {
    setAdminFrameForTest(null);
    isAdminFrame();
    expect(window.sessionStorage.length).toBe(0);
  });
});
