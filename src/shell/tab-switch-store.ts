/**
 * The tab navigator's own switch, published for the shell frame (planning#915, step 4).
 *
 * The bottom bar is drawn by the frame, outside `<Tabs>`, so it cannot hold a `TabTrigger`.
 * A bridge mounted INSIDE `<Tabs>` (`navigation/TabsSwitchBridge.tsx`) registers the
 * trigger's `switchTab` here; the frame calls it, which is exactly what a `TabTrigger` press
 * does, so every tab keeps its mounted state.
 */
import { create } from "zustand";

/** Switch to the tab trigger named `name`; a no-op when that tab is already focused. */
export type TabSwitcher = (name: string) => void;

export interface TabSwitchState {
  readonly switcher: TabSwitcher | null;
  readonly register: (switcher: TabSwitcher) => void;
  /** Removes `switcher` only when it is still the registered one. */
  readonly unregister: (switcher: TabSwitcher) => void;
}

export const useTabSwitchStore = create<TabSwitchState>((set) => ({
  switcher: null,
  register: (switcher) => set({ switcher }),
  unregister: (switcher) =>
    set((s) => (s.switcher === switcher ? { switcher: null } : s)),
}));
