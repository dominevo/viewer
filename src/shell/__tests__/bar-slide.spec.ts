import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { planBarSlide } from "../bar-slide.js";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

describe("the bar's slide", () => {
  it("travels in and out by default", () => {
    expect(planBarSlide(true, false)).toEqual({ to: "shown", animated: true });
    expect(planBarSlide(false, false)).toEqual({ to: "hidden", animated: true });
  });
  it("lands without travelling when motion is reduced", () => {
    expect(planBarSlide(true, true)).toEqual({ to: "shown", animated: false });
    expect(planBarSlide(false, true)).toEqual({ to: "hidden", animated: false });
  });
  it("the frame keeps the bar mounted and tells it whether to show, as a sibling of the slot", () => {
    const frame = readFileSync(path.join(SRC, "shell/ShellFrame.tsx"), "utf8");
    expect(frame).toMatch(/<ShellBottomBar pathname=\{pathname\} visible=\{showBottom\} \/>/);
  });
});
