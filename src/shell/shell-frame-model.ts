/**
 * The shell frame's decisions as pure functions (planning#915): which bars a route wears, is
 * it an entry's root, what a bar press means, where back goes. No React, no router — the
 * frame feeds it, executes its answer, and the specs read it directly.
 */
import type {
  ActiveFrame,
  AppNavItem,
  BackIntent,
  BackTarget,
  ShellBack,
  FrameBars,
  ShellAppNav,
  TabPressIntent,
} from "./shell-frame-types.js";

/** The path without query or trailing slash, so `/cameras/` and `/cameras?x=1` are `/cameras`. */
export function cleanPath(pathname: string): string {
  const bare = pathname.split("?")[0] ?? pathname;
  return bare.length > 1 && bare.endsWith("/") ? bare.slice(0, -1) : bare;
}

function barItems(nav: ShellAppNav): readonly AppNavItem[] {
  return nav.sections.flatMap((section) => section.items);
}

function itemById(nav: ShellAppNav, id: string): AppNavItem | null {
  return (
    [...barItems(nav), ...nav.hiddenRoots].find((item) => item.id === id) ??
    null
  );
}

/** Is the path exactly the root of one of the app's entries (bar entry or hidden root). */
export function isItemRoot(nav: ShellAppNav, pathname: string): boolean {
  const path = cleanPath(pathname);
  return [...barItems(nav), ...nav.hiddenRoots].some(
    (item) => item.path === path,
  );
}

export interface FrameBarsInput {
  readonly pathname: string;
  readonly nav: ShellAppNav;
  readonly active: ActiveFrame;
  /** A screen owns the whole window (grid wall, camera in fill mode). */
  readonly immersive: boolean;
  /** The on-screen keyboard is up: a bottom bar over a form is in the way. */
  readonly keyboardOpen: boolean;
}

/**
 * Which bars the frame draws. Immersive wins, then the app kind: a web app wears the frame's
 * web strip (Back, name, Refresh) and no bottom bar; legacy and undeclared routes keep their own chrome. The Viewer's
 * declared routes wear `root` on an entry's root and `inner` below it, plus the bottom bar
 * (hidden while the keyboard is open). A route the nav says carries no inner bar (a picture)
 * wears none: the frame is the ONE place that decides, and `ScreenHeader` reads it too. The bottom bar is drawn at every width.
 */
export function frameBars(input: FrameBarsInput): FrameBars {
  const { pathname, nav, active, immersive, keyboardOpen } = input;
  if (immersive) return { top: "hidden", bottom: false };
  if (active === "web") return { top: "web", bottom: false };
  if (active === "legacy" || nav.ownerOf(cleanPath(pathname)) === null)
    return { top: "hidden", bottom: false };
  if (!isItemRoot(nav, pathname) && nav.carriesInnerBar?.(cleanPath(pathname)) === false)
    return { top: "hidden", bottom: false };
  return {
    top: isItemRoot(nav, pathname) ? "root" : "inner",
    bottom: !keyboardOpen && !hidesBottomBar(nav, pathname),
  };
}

function hidesBottomBar(nav: ShellAppNav, pathname: string): boolean {
  const path = cleanPath(pathname);
  return (nav.bottomBarHiddenFor ?? []).some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
}

/**
 * What the inner bar's Back does. A screen's own handler wins, `none` draws no Back, and
 * `auto` (or nothing declared) is the model's `backTarget`.
 */
export function resolveBack(
  back: ShellBack | undefined,
  target: BackTarget,
): BackIntent {
  if (typeof back === "function") return { kind: "custom", run: back };
  if (back === "none") return { kind: "none" };
  return target;
}

/**
 * What pressing the bar entry `itemId` does from `pathname`: nothing at its own root, pop back
 * to its root when anywhere deeper inside it (a detail counts), otherwise switch to it.
 */
export function tabPress(
  nav: ShellAppNav,
  pathname: string,
  itemId: string,
): TabPressIntent {
  const item = itemById(nav, itemId);
  if (item === null) return "noop";
  const path = cleanPath(pathname);
  if (path === item.path) return "noop";
  return nav.ownerOf(path) === itemId ? "popToRoot" : "switch";
}

/**
 * Where back goes: pop when the stack has something to pop, otherwise (a cold deep link)
 * replace with the owning entry's root. At a root, or on a route no entry owns, there is none.
 */
export function backTarget(
  nav: ShellAppNav,
  pathname: string,
  canGoBack: boolean,
): BackTarget {
  if (canGoBack) return { kind: "pop" };
  if (isItemRoot(nav, pathname)) return { kind: "none" };
  const ownerId = nav.ownerOf(cleanPath(pathname));
  const owner = ownerId === null ? null : itemById(nav, ownerId);
  return owner === null
    ? { kind: "none" }
    : { kind: "replace", href: owner.path };
}
