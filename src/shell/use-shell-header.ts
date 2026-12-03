/**
 * A screen declares what the frame's top bar shows (planning#915). Claimed in a layout
 * effect while the screen is FOCUSED, so the first painted frame already has the title; a
 * stack screen stays mounted under the one pushed over it, so it releases on blur and
 * re-claims on focus. The latest focused owner wins. The spec carries live closures
 * (`actions`, `back`), so a changed spec re-claims in place.
 */
import { useId, useLayoutEffect } from "react";
import { useIsFocused } from "expo-router";

import { useShellHeaderStore } from "./shell-header-store.js";
import type { ShellHeaderSpec } from "./shell-frame-types.js";

export function useShellHeader(spec: ShellHeaderSpec): void {
  const owner = useId();
  const focused = useIsFocused();
  const claim = useShellHeaderStore((s) => s.claim);
  const release = useShellHeaderStore((s) => s.release);
  useLayoutEffect(() => {
    if (focused) claim(owner, spec);
  }, [focused, owner, spec, claim]);
  useLayoutEffect(() => {
    if (!focused) return undefined;
    return () => release(owner);
  }, [focused, owner, release]);
}
