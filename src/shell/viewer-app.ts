/**
 * The Viewer's own navigation declaration, in the shape a hub app declares (planning#915).
 * Built FROM `navigation/nav-items.ts` — the entry list and the active-route test stay there;
 * this adds only what the frame also needs: which entry a deeper route belongs to.
 */
import type { AppNavItem } from "@dominevo/types";

import { barKindForPath } from "../navigation/bar-kind.js";
import {
  activeNavSegment,
  isNotificationsActive,
  navItems,
  notificationsItem,
  type NavItem,
} from "../navigation/nav-items.js";
import { cleanPath, frameBars } from "./shell-frame-model.js";
import { Bell } from "../lib/icons.js";
import { MEDIA_SECTIONS } from "../media/media-routes.js";
import type {
  ActiveFrame,
  FrameBars,
  ShellActionDecl,
  ShellAppNav,
} from "./shell-frame-types.js";

function declare(item: NavItem): AppNavItem {
  return {
    id: item.name,
    label: { key: `nav.${item.key}`, fallback: item.key },
    icon: item.name,
    path: String(item.href),
  };
}

/**
 * Routes `activeNavSegment` does not light, and the entry each belongs to. A rule is edited
 * from Settings (the notification pages belong to the Viewer itself, see below); the Artifacts gallery and a retrain frame
 * live in the Library; a remote or a device sheet is opened from a camera.
 */
const EXTRA_OWNERS: Readonly<Record<string, string>> = Object.freeze({
  "/rule": "settings",
  "/timelapse-rule": "settings",
  "/summary-rule": "settings",
  "/artifacts": "events",
  "/exports": "events",
  "/retrain": "events",
  "/remote": "cameras",
  "/device": "cameras",
  // The shell's own pages, opened from the avatar sheet: they hang off the Viewer's home.
  "/general-settings": "cameras",
  "/account": "cameras",
});

function isUnder(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

/** The media surface (`/media/**`): the shell frames it, its own capsule is its bottom bar. */
export const MEDIA_OWNER = "media";

/** `/media` and everything under it, the player included. */
export function isMediaPath(pathname: string): boolean {
  return isUnder(cleanPath(pathname), "/media");
}

/** `/media/play/<id>`: the player, a picture that owns the window. */
export function isMediaPlayerPath(pathname: string): boolean {
  return isUnder(cleanPath(pathname), "/media/play");
}

/** The three media section roots (Home, Series, Movies): the root form of the top bar. */
const mediaRoots: readonly AppNavItem[] = MEDIA_SECTIONS.map((section) => ({
  id: section.id === "home" ? MEDIA_OWNER : `${MEDIA_OWNER}-${section.id}`,
  label: { key: section.labelKey, fallback: section.id },
  icon: MEDIA_OWNER,
  path: section.path,
}));

const BAR_NAME_BY_SEGMENT: ReadonlyMap<string, string> = new Map(
  navItems.map((item) => [item.segment, item.name]),
);

export function viewerOwnerOf(pathname: string): string | null {
  const path = cleanPath(pathname);
  // `/notifications` and every page below it belong to the Viewer itself: the hidden root
  // owns them, so no bar entry is lit.
  if (isUnder(path, notificationsItem.segment)) return notificationsItem.name;
  if (isMediaPath(path)) return MEDIA_OWNER;
  const segment = activeNavSegment(path);
  if (segment !== null) return BAR_NAME_BY_SEGMENT.get(segment) ?? null;
  for (const [prefix, owner] of Object.entries(EXTRA_OWNERS)) {
    if (isUnder(path, prefix)) return owner;
  }
  return null;
}

/** `/camera/<id>`: the single-camera detail. */
export function isCameraDetailPath(pathname: string): boolean {
  return isUnder(cleanPath(pathname), "/camera");
}

export const viewerApp: ShellAppNav = {
  appId: null,
  sections: [{ id: "main", label: null, items: navItems.map(declare) }],
  hiddenRoots: [declare(notificationsItem), ...mediaRoots],
  ownerOf: viewerOwnerOf,
  // The shell's own pages stand alone: no bottom bar (planning#915 Q4).
  // A camera is a picture: the bottom bar stays away from it.
  // Media draws its own Home / Series / Movies capsule, so the main tab bar stays away.
  bottomBarHiddenFor: ["/general-settings", "/account", "/camera", "/media"],
  // Camera detail wears the frame's title-less inner bar; an open grid is still a picture
  // with its own chrome (S8).
  carriesInnerBar: (pathname) =>
    barKindForPath(pathname) === "inner" ||
    isCameraDetailPath(pathname) ||
    isMediaPath(pathname),
};

export interface ViewerFrameState {
  readonly immersive?: boolean;
  readonly active?: ActiveFrame;
}

/** The Viewer's bars for a route: the frame and `ScreenHeader` both ask THIS. */
export function viewerFrameBars(
  pathname: string,
  state: ViewerFrameState = {},
): FrameBars {
  return frameBars({
    pathname: pathname === "/" ? "/cameras" : pathname,
    nav: viewerApp,
    active: state.active ?? "viewer",
    immersive: state.immersive ?? false,
    keyboardOpen: false,
  });
}

/**
 * Does the frame draw the inner top bar here? Exactly when `frameBars` says `inner`: an owned
 * route below a root that is no picture, outside immersive and legacy chrome. `ScreenHeader`
 * draws its own bar everywhere this is false.
 */
export function frameDrawsInnerBar(
  pathname: string,
  state: ViewerFrameState = {},
): boolean {
  return viewerFrameBars(pathname, state).top === "inner";
}

export const NOTIFICATIONS_ACTION_TEST_ID = "shell-top-bar-bell";

/**
 * The Viewer's root action: the bell, shown on every root and opening the (hidden)
 * notifications root. Bound to the frame's router by the caller, which also gives the
 * label and the current path. The bell declares its own active state, and a tap while
 * it is active does nothing — the tab button it replaces never dispatched on a focused tab.
 */
export function viewerRootActions(deps: {
  readonly label: string;
  readonly pathname: string;
  readonly open: (href: AppNavItem["path"]) => void;
}): readonly ShellActionDecl[] {
  const active = isNotificationsActive(deps.pathname);
  return [
    {
      id: notificationsItem.name,
      icon: Bell,
      label: deps.label,
      testID: NOTIFICATIONS_ACTION_TEST_ID,
      active,
      onPress: () => {
        if (!active) deps.open(String(notificationsItem.href));
      },
    },
  ];
}
