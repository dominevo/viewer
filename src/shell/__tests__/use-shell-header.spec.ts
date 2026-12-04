/**
 * @vitest-environment jsdom
 *
 * The frame draws the header of the latest FOCUSED owner: a screen covered by a pushed one
 * stops claiming, an unmount restores the one beneath, and two owners never clear each other.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import React from "react";

import { resetTestFocus, setTestFocused } from "../../testing/focus-control.js";
import { topHeader, useShellHeaderStore } from "../shell-header-store.js";
import { useShellHeader } from "../use-shell-header.js";
import { viewerApp, viewerOwnerOf } from "../viewer-app.js";
import { isItemRoot } from "../shell-frame-model.js";

function Probe({ title }: { readonly title: string }): null {
  useShellHeader({ title });
  return null;
}
const probe = (title: string): React.ReactElement =>
  React.createElement(Probe, { title });

const shown = (): string | undefined =>
  topHeader(useShellHeaderStore.getState().owners)?.title;
const count = (): number => useShellHeaderStore.getState().owners.length;

beforeEach(() => {
  resetTestFocus();
  useShellHeaderStore.setState({ owners: [] });
});
afterEach(cleanup);

describe("useShellHeader", () => {
  it("a focused screen claims its header; unmount releases it", () => {
    const { unmount } = render(probe("Rules"));
    expect(shown()).toBe("Rules");
    unmount();
    expect(count()).toBe(0);
  });
  it("a blurred screen does not claim, and re-claims on focus", () => {
    render(probe("Rules"));
    act(() => setTestFocused(false));
    expect(count()).toBe(0);
    act(() => setTestFocused(true));
    expect(shown()).toBe("Rules");
  });
  it("a changed spec replaces the title in place", () => {
    const { rerender } = render(probe("A"));
    rerender(probe("B"));
    expect(shown()).toBe("B");
    expect(count()).toBe(1);
  });
  it("the latest owner wins and unmounting it restores the one beneath", () => {
    const first = render(probe("List"));
    const second = render(probe("Detail"));
    expect(shown()).toBe("Detail");
    second.unmount();
    expect(shown()).toBe("List");
    first.unmount();
  });
  it("two owners never clear each other: releasing the lower leaves the upper", () => {
    const lower = render(probe("List"));
    render(probe("Detail"));
    lower.unmount();
    expect(shown()).toBe("Detail");
    expect(count()).toBe(1);
  });
});

describe("the Viewer declaration", () => {
  it("is built from the nav items: the four bar entries, the bell as a hidden root", () => {
    expect(viewerApp.sections[0]?.items.map((i) => i.id)).toEqual([
      "cameras",
      "grids",
      "events",
      "settings",
    ]);
    expect(viewerApp.hiddenRoots.map((i) => i.id)).toEqual([
      "notifications",
      "media",
      "media-series",
      "media-movies",
    ]);
    expect(isItemRoot(viewerApp, "/notifications")).toBe(true);
  });
  it.each([
    ["/cameras", "cameras"],
    ["/camera/12", "cameras"],
    ["/remote/12", "cameras"],
    ["/grids", "grids"],
    ["/grid/4", "grids"],
    ["/grid/4/edit", "grids"],
    ["/events", "events"],
    ["/artifacts", "events"],
    ["/exports", "events"],
    ["/retrain/9", "events"],
    ["/settings", "settings"],
    ["/settings/cameras", "settings"],
    ["/rule/3/conditions", "settings"],
    ["/timelapse-rule/new", "settings"],
    ["/summary-rule/new", "settings"],
    ["/notifications", "notifications"],
    ["/notifications/rule/3/history", "notifications"],
    ["/notifications/rules", "notifications"],
  ])("%s belongs to %s", (path, owner) => {
    expect(viewerOwnerOf(path)).toBe(owner);
  });
  it("a route nothing declares has no owner", () => {
    expect(viewerOwnerOf("/plugin/page")).toBeNull();
  });
  it.each(["/media", "/media/series", "/media/movies", "/media/series/s1", "/media/movie/m1", "/media/search", "/media/settings", "/media/play/e1"])(
    "%s belongs to the media surface",
    (path) => {
      expect(viewerOwnerOf(path)).toBe("media");
    },
  );
});

describe("an inline spec", () => {
  it("is one spec while its fields are the same: the store is not re-claimed", async () => {
    const { sameSpec } = await import("../use-shell-header.js");
    const actions = [] as const;
    expect(sameSpec({ title: "A", actions }, { title: "A", actions })).toBe(true);
    expect(sameSpec({ title: "A" }, { title: "B" })).toBe(false);
  });

  it("re-rendering with an equal inline spec does not touch the store", () => {
    const seen: unknown[] = [];
    const unsub = useShellHeaderStore.subscribe((s) => seen.push(s.owners));
    function Inline(): null {
      useShellHeader({ title: "Rules" });
      return null;
    }
    const { rerender } = render(React.createElement(Inline));
    const afterMount = seen.length;
    rerender(React.createElement(Inline));
    rerender(React.createElement(Inline));
    unsub();
    expect(seen.length).toBe(afterMount);
  });
});

describe("the Viewer's frame rules (S5a)", () => {
  it("General settings and Account are owned (so the frame draws them) and carry no bottom bar", async () => {
    const { frameBars } = await import("../shell-frame-model.js");
    for (const path of ["/general-settings", "/account"]) {
      expect(viewerOwnerOf(path), path).not.toBeNull();
      expect(
        frameBars({
          pathname: path,
          nav: viewerApp,
          active: "viewer",
          immersive: false,
          keyboardOpen: false,
        }),
        path,
      ).toEqual({ top: "inner", bottom: false });
    }
  });
  it("another inner screen keeps its bottom bar", async () => {
    const { frameBars } = await import("../shell-frame-model.js");
    expect(
      frameBars({
        pathname: "/settings/cameras",
        nav: viewerApp,
        active: "viewer",
        immersive: false,
        keyboardOpen: false,
      }),
    ).toEqual({ top: "inner", bottom: true });
  });
  it("the frame draws the inner bar on settings pages, rules and the camera detail, never on a grid wall or a media section root", async () => {
    const { frameDrawsInnerBar } = await import("../viewer-app.js");
    for (const p of ["/settings/cameras", "/account", "/general-settings", "/notifications/rules", "/rule/3", "/grid/7/edit", "/camera/4", "/media/search", "/media/settings", "/media/movie/m1", "/media/series/s1"])
      expect(frameDrawsInnerBar(p), p).toBe(true);
    for (const p of ["/cameras", "/settings", "/grid/7", "/grid/adhoc", "/media", "/media/series", "/media/movies", "/events"])
      expect(frameDrawsInnerBar(p), p).toBe(false);
  });
});

describe("the media surface's frame", () => {
  it("wears the root bar on the three section roots and no main bottom bar (media draws its own capsule)", async () => {
    const { viewerFrameBars } = await import("../viewer-app.js");
    for (const p of ["/media", "/media/series", "/media/movies"])
      expect(viewerFrameBars(p), p).toEqual({ top: "root", bottom: false });
  });
  it("wears the inner bar on every page below a root, still without the main bottom bar", async () => {
    const { viewerFrameBars } = await import("../viewer-app.js");
    for (const p of ["/media/search", "/media/settings", "/media/movie/m1", "/media/series/s1"])
      expect(viewerFrameBars(p), p).toEqual({ top: "inner", bottom: false });
  });
  it("the player is immersive: no shell bars", async () => {
    const { viewerFrameBars } = await import("../viewer-app.js");
    expect(viewerFrameBars("/media/play/e1", { immersive: true })).toEqual({ top: "hidden", bottom: false });
  });
});

describe("the camera detail's frame", () => {
  it("wears the inner bar and no bottom bar; immersive (fill) wears none", async () => {
    const { viewerFrameBars } = await import("../viewer-app.js");
    expect(viewerFrameBars("/camera/4")).toEqual({ top: "inner", bottom: false });
    expect(viewerFrameBars("/camera/4", { immersive: true })).toEqual({ top: "hidden", bottom: false });
  });
});

describe("one decision for the inner bar", () => {
  it("frameDrawsInnerBar IS frameBars' answer: immersive or legacy chrome on a covered route draws no frame bar, so ScreenHeader keeps its own", async () => {
    const { frameDrawsInnerBar, viewerFrameBars } = await import("../viewer-app.js");
    expect(frameDrawsInnerBar("/grid/7/edit")).toBe(true);
    expect(frameDrawsInnerBar("/grid/7/edit", { immersive: true })).toBe(false);
    expect(frameDrawsInnerBar("/grid/7/edit", { active: "legacy" })).toBe(false);
    expect(viewerFrameBars("/grid/7/edit", { immersive: true }).top).toBe("hidden");
  });
});
