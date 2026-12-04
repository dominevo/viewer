import { describe, expect, it } from "vitest";

import { isPlainPrimaryClick } from "../nav-link-click.js";

describe("which click on a bar link the app takes over", () => {
  it("a plain left click", () => {
    expect(isPlainPrimaryClick({ button: 0 })).toBe(true);
    expect(isPlainPrimaryClick({})).toBe(true);
  });
  it.each([
    ["cmd", { button: 0, metaKey: true }],
    ["ctrl", { button: 0, ctrlKey: true }],
    ["shift", { button: 0, shiftKey: true }],
    ["alt", { button: 0, altKey: true }],
    ["middle button", { button: 1 }],
    ["target=_blank", { button: 0, currentTarget: { target: "_blank" } }],
    ["already prevented", { button: 0, defaultPrevented: true }],
  ])("%s is the browser's", (_name, e) => {
    expect(isPlainPrimaryClick(e)).toBe(false);
  });
});
