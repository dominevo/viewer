/**
 * What a section toolbar's Back does (planning#956). A screen's own handler wins; otherwise, on a
 * route below one of the app's roots, Back is the model's `backTarget` (pop, or replace with the
 * owning root from a cold link); at a root there is none. The frame no longer draws Back — the
 * toolbar does, through this.
 */
import { usePathname, useRouter } from "expo-router";

import { backTarget, isItemRoot, resolveBack } from "./shell-frame-model.js";
import type { ShellBack } from "./shell-frame-types.js";
import { isShellScreenPath } from "../apps/native-route.js";
import { shellPagesApp } from "./shell-pages.js";
import { viewerApp } from "./viewer-app.js";

export function useToolbarBack(back?: ShellBack): (() => void) | undefined {
  const pathname = usePathname();
  const router = useRouter();
  const path = pathname === "/" ? "/cameras" : pathname;
  // A page of the shell backs out to the app the shell opens; every other route belongs to the Viewer.
  const nav = isShellScreenPath(path) ? shellPagesApp : viewerApp;
  // `auto`: Back exists only below a root of an app the shell knows; a custom handler always wins.
  const auto = nav.ownerOf(path) !== null && !isItemRoot(nav, path);
  const wanted =
    typeof back === "function" || (back !== "none" && auto);
  if (!wanted) return undefined;
  return (): void => {
    const intent = resolveBack(back, backTarget(nav, path, router.canGoBack()));
    if (intent.kind === "custom") intent.run();
    else if (intent.kind === "pop") router.back();
    else if (intent.kind === "replace") router.replace(intent.href);
  };
}
