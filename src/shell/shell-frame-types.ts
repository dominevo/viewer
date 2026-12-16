/**
 * The shell frame's vocabulary (planning#915) — types only.
 *
 * A navigation declaration is the hub's own `AppNavItem` / `AppNavSection` (what an app
 * declares in `app-source.cap.ts`), so the Viewer's tabs, a hub app's side list and a
 * plugin's list are one shape. Nothing here imports React or the router: the model and its
 * specs read it directly.
 */
import type { AppNavItem, AppNavSection } from "@dominevo/types";
import type { ReactNode } from "react";

import type { HeaderAction } from "../components/ScreenHeader.js";

export type { AppNavItem, AppNavSection };

/** An action the frame's top bar draws — today's `ScreenHeader` action, unchanged. */
export type ShellActionDecl = HeaderAction;

/** What an app tells the frame about its own screens. */
export interface ShellAppNav {
  /** The hub app id; `null` is the Viewer, the app the shell hosts itself. */
  readonly appId: string | null;
  /** The bottom bar / side list entries, in order. */
  readonly sections: readonly AppNavSection[];
  /** Roots that are not a bar entry (the bell's notifications page). */
  readonly hiddenRoots: readonly AppNavItem[];
  /** The id of the entry a path belongs to (a detail belongs to its list); `null` = undeclared. */
  readonly ownerOf: (pathname: string) => string | null;
  /** Path prefixes whose screens carry no bottom bar (a prefix matches itself and what is under it). */
  /**
   * Does the frame draw the inner top bar on this route? Absent = on every owned route below a
   * root. A route that is a picture (camera detail, an open grid) answers no and keeps its own chrome.
   */
  readonly carriesInnerBar?: (pathname: string) => boolean;
  /** Path prefixes whose screens carry no bottom bar (a prefix matches itself and what is under it). */
  readonly bottomBarHiddenFor?: readonly string[];
}

/** How a screen asks the top bar to back out. */
export type ShellBack = "auto" | "none" | (() => void);

/** What a screen declares for the top bar. */
export interface ShellHeaderSpec {
  /** Omitted ⟹ the title-less inner bar: no title block, no space held for one. */
  readonly title?: string;
  readonly subtitle?: string;
  readonly back?: ShellBack;
  /**
   * Inner form only: the bar is transparent and floats over the page, which runs edge to edge
   * under the status bar (a hero backdrop). The frame does not push the page down, and the bar's
   * buttons wear a scrim so they stay legible over the picture.
   */
  readonly overlay?: boolean;
  /**
   * Which form the bar takes when the declaring screen is an app's own (a plugin, which has no
   * route the frame can classify): `root` (avatar, title, actions) or `inner` (‹, title, actions).
   * A Viewer screen leaves it out: its route decides.
   */
  readonly form?: "root" | "inner";
  /** Actions drawn at the LEFT, right after Back (a picture's navigation / context). */
  readonly leftActions?: readonly ShellActionDecl[];
  /**
   * `bar`: the left actions are drawn in ONE glass pill (`GlassActionBar`) instead of loose,
   * the left twin of `actionsStyle` (planning#1294). Absent = loose glyphs.
   */
  readonly leftActionsStyle?: "bar";
  readonly actions?: readonly ShellActionDecl[];
  /**
   * `bar`: the actions, their `⋯` and `right` are drawn in one glass pill (`GlassActionBar`),
   * the one of the Cameras list cards (planning#1219). Absent = loose glyphs, every other screen.
   */
  readonly actionsStyle?: "bar";
  /** Actions that did not fit the bar: drawn behind its `⋯` menu, after `actions`. */
  readonly overflowActions?: readonly ShellActionDecl[];
  /** Non-button content after the actions (a text label, a status). */
  readonly right?: ReactNode;
  /** Host API 6: a small image or glyph drawn between Back / the app tile and the title (an app's own logo). */
  readonly logo?: ReactNode;
  /** Host API 9: the title is a button (a picker, a switcher). */
  readonly onTitlePress?: () => void;
  /** Host API 9: a count after the title. */
  readonly titleBadge?: number | null;
}

/** The top bar the frame draws: a root list page, an inner screen, a web app, or none. */
export type TopBarKind = "root" | "inner" | "web" | "hidden";

export interface FrameBars {
  readonly top: TopBarKind;
  readonly bottom: boolean;
}

/**
 * Who is in the frame: the Viewer (declared screens), a web app, or `legacy` — media, an
 * rn-plugin, an undeclared route, anything that still draws its own chrome.
 */
export type ActiveFrame = "viewer" | "web" | "legacy";

/** What pressing a bar entry means. The model never calls the router. */
export type TabPressIntent = "noop" | "popToRoot" | "switch";

/** Where back goes. `replace` is the cold deep link: nothing to pop, so land on the owning root. */
export type BackTarget =
  | { readonly kind: "pop" }
  | { readonly kind: "replace"; readonly href: string }
  | { readonly kind: "none" };

/** What pressing the inner bar's Back does: the screen's own handler, or the model's answer. */
export type BackIntent =
  | { readonly kind: "custom"; readonly run: () => void }
  | BackTarget;
