/**
 * A screen declares what the frame's top bar shows (planning#915). Claimed in a layout
 * effect while the screen is FOCUSED, so the first painted frame already has the title (`enabled: false` claims nothing: a screen whose route the frame does not cover); a
 * stack screen stays mounted under the one pushed over it, so it releases on blur and
 * re-claims on focus. The latest focused owner wins. The spec carries live closures
 * (`actions`, `back`), so a changed spec re-claims in place.
 */
import { useId, useLayoutEffect, useRef } from "react";
import { useIsFocused } from "expo-router";

import { useShellHeaderStore } from "./shell-header-store.js";
import type { ShellHeaderSpec } from "./shell-frame-types.js";

/** Same fields, same references: a screen that builds its spec inline every render is one spec. */
export function sameSpec(a: ShellHeaderSpec, b: ShellHeaderSpec): boolean {
  return (
    a.title === b.title &&
    a.subtitle === b.subtitle &&
    a.back === b.back &&
    a.overlay === b.overlay &&
    a.form === b.form &&
    a.leftActions === b.leftActions &&
    a.leftActionsStyle === b.leftActionsStyle &&
    a.actions === b.actions &&
    a.actionsStyle === b.actionsStyle &&
    a.overflowActions === b.overflowActions &&
    a.right === b.right &&
    a.logo === b.logo &&
    a.onTitlePress === b.onTitlePress &&
    a.titleBadge === b.titleBadge
  );
}

export function useShellHeader(next: ShellHeaderSpec, enabled = true, ownerPrefix = ""): void {
  const kept = useRef(next);
  if (!sameSpec(kept.current, next)) kept.current = next;
  const spec = kept.current;
  const id = useId();
  const owner = `${ownerPrefix}${id}`;
  const focused = useIsFocused();
  const claim = useShellHeaderStore((s) => s.claim);
  const release = useShellHeaderStore((s) => s.release);
  useLayoutEffect(() => {
    if (focused && enabled) claim(owner, spec);
  }, [focused, enabled, owner, spec, claim]);
  useLayoutEffect(() => {
    if (!focused || !enabled) return undefined;
    return () => release(owner);
  }, [focused, enabled, owner, release]);
}
