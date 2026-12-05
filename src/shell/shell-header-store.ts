/**
 * The owner stack behind the top bar's header (planning#915): every focused screen that
 * declares a header registers it under its own owner id; the latest registration shown wins.
 * The same shape as the immersive owners in `apps/app-store.ts`: a release removes only the
 * releasing owner's entry, so one screen's cleanup never clears another's claim.
 */
import { create } from "zustand";

import type { ShellHeaderSpec } from "./shell-frame-types.js";

export interface ShellHeaderOwner {
  readonly owner: string;
  readonly spec: ShellHeaderSpec;
}

export interface ShellHeaderState {
  readonly owners: readonly ShellHeaderOwner[];
  /** Register or replace an owner's spec. A re-claim keeps the owner's place in the stack. */
  readonly claim: (owner: string, spec: ShellHeaderSpec) => void;
  readonly release: (owner: string) => void;
  /** The painted height of the toolbar under the strip (0 when none): an overlay app starts below it. */
  readonly toolbarHeight: number;
  readonly setToolbarHeight: (height: number) => void;
}

export const useShellHeaderStore = create<ShellHeaderState>((set) => ({
  owners: [],
  toolbarHeight: 0,
  setToolbarHeight: (toolbarHeight) => set((s) => (s.toolbarHeight === toolbarHeight ? s : { toolbarHeight })),
  claim: (owner, spec) =>
    set((s) =>
      s.owners.some((o) => o.owner === owner)
        ? {
            owners: s.owners.map((o) =>
              o.owner === owner ? { owner, spec } : o,
            ),
          }
        : { owners: [...s.owners, { owner, spec }] },
    ),
  release: (owner) =>
    set((s) => ({ owners: s.owners.filter((o) => o.owner !== owner) })),
}));

/** The header the frame draws: the latest owner still claiming, `null` when none. */
export function topHeader(
  owners: readonly ShellHeaderOwner[],
): ShellHeaderSpec | null {
  return owners.length === 0 ? null : (owners[owners.length - 1]?.spec ?? null);
}

/** Owner-id prefix of a header a plugin app declares through the kit bridge. */
export const PLUGIN_HEADER_PREFIX = "plugin:";

/**
 * The header the frame draws for the surface on screen: a plugin app's own claims while a plugin is
 * open, the Viewer screens' claims otherwise. A Viewer screen stays mounted under a plugin overlay
 * and must never lend it a toolbar (or the other way round).
 */
export function headerFor(
  owners: readonly ShellHeaderOwner[],
  pluginOpen: boolean,
): ShellHeaderSpec | null {
  return topHeader(
    owners.filter((o) => o.owner.startsWith(PLUGIN_HEADER_PREFIX) === pluginOpen),
  );
}
