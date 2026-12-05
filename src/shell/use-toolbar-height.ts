import { useShellHeaderStore } from "./shell-header-store.js";

/** The painted height of the toolbar under the strip, for an overlay app that must start below it. */
export function useToolbarHeight(): number {
  return useShellHeaderStore((s) => s.toolbarHeight);
}
