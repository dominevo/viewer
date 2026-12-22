/**
 * The Viewer's own navigation declaration, in the shape a hub app declares (planning#915).
 * Built FROM `navigation/nav-items.ts` — the entry list and the active-route test stay there;
 * this adds only what the frame also needs: which entry a deeper route belongs to.
 */
import type { AppNavItem } from "@dominevo/types";

import { NATIVE_APP_ROUTE_FAMILIES } from "../apps/app-catalog.js";
import { barKindForPath } from "../navigation/bar-kind.js";
import {
  activeNavSegment,
  navItems,
  notificationsItem,
  type NavItem,
} from "../navigation/nav-items.js";
import { cleanPath, frameBars } from "./shell-frame-model.js";
import { MEDIA_SECTIONS } from "../media/media-routes.js";
import type {
  ActiveFrame,
  FrameBars,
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

/** The three media section roots (Home, Series, Movies): the root form of the top bar. */
const mediaRoots: readonly AppNavItem[] = MEDIA_SECTIONS.map((section) => ({
  id: section.id === "home" ? MEDIA_OWNER : `${MEDIA_OWNER}-${section.id}`,
  label: { key: section.labelKey, fallback: section.id },
  icon: MEDIA_OWNER,
  path: section.path,
}));

/**
 * The other native-route apps (Calendar, Intercom): each is the root of its own app, owned by an
 * entry named after the route, so the frame draws the ONE bar (app tile, title, actions) there.
 * Media has its own sections above.
 */
const OWN_APP_FAMILIES: readonly string[] = NATIVE_APP_ROUTE_FAMILIES.filter(
  (family) => family !== "/media",
);

const ownAppRoots: readonly AppNavItem[] = OWN_APP_FAMILIES.map((family) => ({
  id: family.slice(1),
  label: { key: `nav.${family.slice(1)}`, fallback: family.slice(1) },
  icon: family.slice(1),
  path: family,
}));

/** The native app (other than media) whose route family holds the path, or `null`. */
function ownAppOf(path: string): string | null {
  const family = OWN_APP_FAMILIES.find((prefix) => isUnder(path, prefix));
  return family === undefined ? null : family.slice(1);
}

const BAR_NAME_BY_SEGMENT: ReadonlyMap<string, string> = new Map(
  navItems.map((item) => [item.segment, item.name]),
);

export function viewerOwnerOf(pathname: string): string | null {
  const path = cleanPath(pathname);
  // `/notifications` and every page below it belong to the Viewer itself: the hidden root
  // owns them, so no bar entry is lit.
  if (isUnder(path, notificationsItem.segment)) return notificationsItem.name;
  if (isMediaPath(path)) return MEDIA_OWNER;
  const ownApp = ownAppOf(path);
  if (ownApp !== null) return ownApp;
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
  hiddenRoots: [declare(notificationsItem), ...mediaRoots, ...ownAppRoots],
  ownerOf: viewerOwnerOf,
  // A camera is a picture: the bottom bar stays away from it.
  // Media draws its own Home / Series / Movies capsule, so the main tab bar stays away.
  // Calendar and Intercom are apps of their own, like media: no Viewer bottom bar there.
  bottomBarHiddenFor: ["/camera", ...NATIVE_APP_ROUTE_FAMILIES],
  // Camera detail wears the frame's title-less inner bar; an open grid is still a picture
  // with its own chrome (S8).
  carriesInnerBar: (pathname) =>
    barKindForPath(pathname) === "inner" ||
    isCameraDetailPath(pathname) ||
    isMediaPath(pathname) ||
    ownAppOf(cleanPath(pathname)) !== null,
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
