import { describe, expect, it } from "vitest";

import { PLUGIN_HEADER_PREFIX, headerFor, type ShellHeaderOwner } from "../shell-header-store.js";

const owners: readonly ShellHeaderOwner[] = [
  { owner: "r1", spec: { title: "Viewer screen" } },
  { owner: `${PLUGIN_HEADER_PREFIX}p1`, spec: { title: "Plugin page" } },
];

describe("headerFor", () => {
  it("a plugin app sees only its own claims", () => {
    expect(headerFor(owners, true)?.title).toBe("Plugin page");
    expect(headerFor([owners[0]!], true)).toBeNull();
  });
  it("a Viewer screen never receives a plugin's claim", () => {
    expect(headerFor(owners, false)?.title).toBe("Viewer screen");
    expect(headerFor([owners[1]!], false)).toBeNull();
  });
});
