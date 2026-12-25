/**
 * The shell's top bar is ONE bar per screen (`ShellBar`, planning#956, planning#964): the screen's
 * title, Back and actions are DECLARED into it (`ScreenHeader`, `useShellHeader`, the camera's
 * `useCameraFrameHeader`) and the frame draws them; there is no second toolbar row under it and no
 * bell (notifications are a standalone app). This guard keeps it that way:
 *   - no screen spends the top safe-area inset for a header of its own, or draws its own Back;
 *   - no screen draws the `ScreenToolbar` ROW itself: it is the fallback `ScreenHeader` and the
 *     kit's toolbar draw only where the shell draws no bar;
 *   - no second bar style: the bar's height lives in `ShellBar` alone, and neither the bar nor the
 *     toolbar centres a title.
 * An entry in an allow-list below is a place that really has no shell bar, with its reason.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Where `useScreenTopInset` may be read: only a bar that sits where the frame draws none. */
const TOP_INSET_HOOK_ALLOWED: Readonly<Record<string, string>> = {
  "media/MediaPlayerScreen.tsx": "the picture's own controls sit under the shell bar, which spent the inset",
  "components/ui/ScopeBar.tsx": "the scope bar under the frame's bar; clears the notch only when embedded",
  "screens/CameraDetailScreen.tsx": "fill mode: a picture that owns the window",
  "components/ui/ScreenToolbar.tsx": "the row fallback where no shell bar is drawn (0 under a bar)",
};

/** Where `insets.top` may be spent in a screen or component: no frame bar there. */
const INSETS_TOP_ALLOWED: Readonly<Record<string, string>> = {
  "screens/CameraDetailScreen.tsx": "immersive camera picture",
  "screens/GridViewScreen.tsx": "immersive grid wall and its floating back over the non-wall states",
  "screens/WallScreen.tsx": "the floating grid picker over a full-screen wall, where the bar is hidden",
  "screens/LoginScreen.tsx": "sign-in, before any shell exists",
  "screens/settings/LogsModal.tsx": "a full-screen modal",
  "media/MediaPlayerScreen.tsx": "player over the picture",
  "media/components/MediaCastRow.tsx": "media detail layout under the shell bar",
  "media/components/MediaSeriesInfoSheet.tsx": "a sheet's own top edge",
  "apps/ShellRail.tsx": "the shell's own rail",
  "components/ui/ScopeBar.tsx": "the scope bar (via useScreenTopInset)",
  "components/ui/SheetModal.tsx": "a sheet's own top edge",
  "components/ui/ConnectingIndicator.tsx": "a floating status pill over the page",
  "components/camera/CustomZoneDrawOverlay.tsx": "overlay over the camera picture",
  "components/camera/ptz/PtzOverlay.tsx": "overlay over the camera picture",
  "components/camera/remote/RemoteSheet.tsx": "a sheet's own top edge",
  "components/camera/theater/LandscapeTimelineOverlay.tsx": "landscape overlay over the picture",
  "components/events/track/TrackDetailModal.tsx": "a full-screen modal",
  "components/media/MediaViewerModal.tsx": "a full-screen modal",
};

/** Where a ‹ / ← glyph may be a control outside the shell: paging, in-panel back, the player. */
const CHEVRON_ALLOWED: Readonly<Record<string, string>> = {
  "components/ui/CarouselPager.tsx": "pager: previous page",
  "components/media/MediaGallery.tsx": "gallery: previous attachment and the carousel arrow",
  "components/camera/PtzControls.tsx": "pan left",
  "components/camera/theater/use-camera-frame-header.tsx": "the date pill's previous / next day arrows, not a Back",
  "components/camera/theater/TimelineToolbarInline.tsx": "timeline toolbar: step back inside the picture's chrome",
  "components/camera/theater/TimelinePanelHost.tsx": "back inside a timeline panel over the picture",
  "components/camera/accessory-panel/AccessoryDeviceSheet.tsx": "back between the pages of a sheet",
  "components/camera/accessory-panel/CameraAccessoryPanel.tsx": "back inside an accessory panel",
  "components/camera/clips/ClipStageView.tsx": "clip stage: previous clip",
  "components/device-value-picker/DeviceValueSheet.tsx": "drill-up inside a sheet",
  "components/events/track/TrackDetailView.tsx": "track detail: previous track inside the modal",
  "screens/CameraDetailScreen.tsx": "immersive camera: its own chrome over the picture",
  "screens/DeviceDetailBody.tsx": "back from the Tile section inside the device sheet or panel, where no shell bar is",
  "screens/retrain/editor/RetrainEditorScreen.tsx": "previous-frame ACTION, not a back",
  "media/MediaPlayerScreen.tsx": "player over the picture",
  "media/MediaPlayerBars.tsx": "player chrome over the picture",
};

/** The only files that may draw the `ScreenToolbar` row: the fallback where no shell bar exists. */
const TOOLBAR_ROW_ALLOWED: Readonly<Record<string, string>> = {
  "components/ScreenHeader.tsx": "draws the row only where the frame draws no bar",
  "plugins/AppSections.tsx": "draws the KIT toolbar (it declares into the bar), not the row",
  "plugins/kit-toolbar.tsx": "the plugin kit's toolbar: declares into the bar, a row only where no bar is drawn",
};

/** The only places that may know the bar's height: the bar itself, its model, the web strip's offset. */
const BAR_HEIGHT_ALLOWED: Readonly<Record<string, string>> = {
  "shell/ShellBar.tsx": "the one bar",
  "navigation/bar-kind.ts": "the bar's metrics",
  "apps/shell-model.ts": "the web strip's offset below the bar",
  "screens/camera-detail/frame-top.ts": "camera detail geometry under the bar: the page draws no header row of its own",
  "live/ondemand-insets.ts": "on-demand player geometry under the bar (moves with the camera header)",
  "screens/GridViewScreen.tsx": "the Wall tab hosts the grid under the bar: the tiles' viewport is the window minus the bar",
};

const CHEVRON_USE = /<(ChevronLeft|ArrowLeft)\b|\bicon\s*[=:]\s*\{?\s*(ChevronLeft|ArrowLeft)\b/;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (name === "__tests__") return [];
    if (statSync(full).isDirectory()) return walk(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

/** Source without comments, so prose about a removed pattern never trips the guard. */
function code(file: string): string {
  return readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

interface Violation {
  readonly rel: string;
  readonly rule: string;
}

function findViolations(files: readonly string[], root = SRC): Violation[] {
  const out: Violation[] = [];
  for (const file of files) {
    const rel = path.relative(root, file);
    const src = code(file);
    if (/\buseScreenTopInset\s*\(/.test(src) && TOP_INSET_HOOK_ALLOWED[rel] === undefined)
      out.push({ rel, rule: "useScreenTopInset outside the allow-list" });
    if (/\binsets\.top\b/.test(src) && INSETS_TOP_ALLOWED[rel] === undefined)
      out.push({ rel, rule: "insets.top spent for a header outside the allow-list" });
    if (/\bHeaderBackButton\b/.test(src)) out.push({ rel, rule: "HeaderBackButton (Back is the shell's ‹ chevron)" });
    if (CHEVRON_USE.test(src) && CHEVRON_ALLOWED[rel] === undefined)
      out.push({ rel, rule: "a ‹ / ← control outside the allow-list (use ShellBackButton)" });
  }
  return out;
}

const FILES = ["screens", "components", "media", "apps"].flatMap((d) => walk(path.join(SRC, d)));
const ALL_FILES = walk(SRC);

const TOOLBAR_ROW_USE = /<ScreenToolbar\b/;

describe("no screen draws its own header", () => {
  it("the scan sees the screens and components", () => {
    expect(FILES.length).toBeGreaterThan(100);
  });

  it("no screen or component spends the top inset for, or draws Back in, a header of its own", () => {
    expect(findViolations(FILES)).toEqual([]);
  });

  it("every allow-list entry still exists and still needs its entry", () => {
    for (const rel of Object.keys(TOP_INSET_HOOK_ALLOWED))
      expect(/\buseScreenTopInset\s*\(/.test(code(path.join(SRC, rel))), rel).toBe(true);
    for (const rel of Object.keys(CHEVRON_ALLOWED))
      expect(CHEVRON_USE.test(code(path.join(SRC, rel))), rel).toBe(true);
    for (const rel of Object.keys(INSETS_TOP_ALLOWED))
      expect(/\binsets\.top\b|\buseScreenTopInset\s*\(/.test(code(path.join(SRC, rel))), rel).toBe(true);
  });

  it("no screen draws the toolbar row itself: it declares into the one bar", () => {
    const drawers = ALL_FILES.filter((f) => TOOLBAR_ROW_USE.test(code(f))).map((f) => path.relative(SRC, f));
    expect(drawers.filter((rel) => TOOLBAR_ROW_ALLOWED[rel] === undefined && rel !== "components/ui/ScreenToolbar.tsx")).toEqual([]);
  });

  it("ScreenHeader, the kit toolbar and the camera header all declare into the bar", () => {
    for (const rel of ["components/ScreenHeader.tsx", "plugins/kit-toolbar.tsx", "components/camera/theater/use-camera-frame-header.tsx"])
      expect(/\buseShellHeader\s*\(/.test(code(path.join(SRC, rel))), rel).toBe(true);
  });

  it("the frame draws no toolbar row under the bar, and nothing draws a bell", () => {
    expect(code(path.join(SRC, "shell/ShellFrame.tsx"))).not.toMatch(/ScreenToolbar/);
    for (const f of ALL_FILES) expect(code(f), path.relative(SRC, f)).not.toMatch(/shell-top-bar-bell|viewerRootActions/);
  });

  it("one bar style: the bar's height is read only by ShellBar and its model", () => {
    const readers = ALL_FILES.filter((f) => /\b(homeBarHeight|PHONE_BAR_HEIGHT|WIDE_BAR_HEIGHT)\b/.test(code(f))).map((f) => path.relative(SRC, f));
    expect(readers.filter((rel) => BAR_HEIGHT_ALLOWED[rel] === undefined && !rel.includes("__tests__"))).toEqual([]);
  });

  it("every bar renders through ShellBar, and neither bar nor toolbar centres a title", () => {
    for (const rel of ["shell/ShellTopBar.tsx", "apps/ShellStrip.tsx"])
      expect(readFileSync(path.join(SRC, rel), "utf8"), rel).toContain("<ShellBar");
    // The title block is ONE piece, `BarTitle`, drawn by both the bar and the toolbar.
    for (const rel of ["shell/ShellBar.tsx", "components/ui/ScreenToolbar.tsx"])
      expect(code(path.join(SRC, rel)), rel).toContain("<BarTitle");
    for (const rel of ["shell/ShellBar.tsx", "components/ui/ScreenToolbar.tsx", "shell/BarTitle.tsx"]) {
      const src = code(path.join(SRC, rel));
      expect(src, rel).not.toMatch(/textAlign:\s*["']center|justifyContent:\s*["']center[^}]*\btitle|centreTitle|position:\s*["']absolute,[^}]*title/i);
    }
    expect(code(path.join(SRC, "shell/BarTitle.tsx")), "shell/BarTitle.tsx").toMatch(/title[A-Za-z]*:\s*\{[^}]*flex:\s*1/);
  });

  it("the shell's Back is the one chevron: the toolbar, the strip and the grid chip draw ShellBackButton", () => {
    expect(readFileSync(path.join(SRC, "apps/ShellStrip.tsx"), "utf8")).toContain("<ShellBackButton");
    expect(readFileSync(path.join(SRC, "components/ui/ScreenToolbar.tsx"), "utf8")).toContain("<ShellBackButton");
    expect(readFileSync(path.join(SRC, "screens/GridViewScreen.tsx"), "utf8")).toContain("<ShellBackButton");
  });
});
