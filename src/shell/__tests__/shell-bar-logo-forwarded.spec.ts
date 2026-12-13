/**
 * Host API 6: a plugin's `ScreenToolbar logo` is declared into the shell header and must reach the
 * bar on screen. Every place that draws `ShellBar` from a declared header (the frame's top bar and a
 * plugin app's strip) forwards `logo`; the strip once dropped it, so an app's logo never showed.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

const BARS_FROM_DECLARED_HEADER: readonly string[] = ["shell/ShellTopBar.tsx", "apps/ShellStrip.tsx"];

function shellBarJsx(file: string): string {
  const text = readFileSync(path.join(SRC, file), "utf8");
  const start = text.indexOf("<ShellBar");
  expect(start, `${file} draws ShellBar`).toBeGreaterThanOrEqual(0);
  return text.slice(start, text.indexOf("/>", text.lastIndexOf("overflowActions=", text.length)) + 2);
}

describe("the declared logo reaches the bar", () => {
  for (const file of BARS_FROM_DECLARED_HEADER) {
    it(`${file} forwards logo to ShellBar`, () => {
      expect(shellBarJsx(file)).toMatch(/\blogo=\{/);
    });
  }
});
