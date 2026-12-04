/**
 * The shell frame draws the ONE top bar (planning#915); a screen only declares into it through
 * `ScreenHeader` / `useShellHeader`. This guard keeps a screen from drawing its own top chrome
 * again: spending the top safe-area inset for a header of its own, or drawing its own Back.
 * An entry in an allow-list below is a place that really has no frame bar, with its reason.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Where `useScreenTopInset` may be read: only a bar that sits where the frame draws none. */
const TOP_INSET_HOOK_ALLOWED: Readonly<Record<string, string>> = {
  "components/ScreenHeader.tsx": "draws its own bar only where no frame bar exists (media pages, a modal, a plugin)",
  "components/ui/ScopeBar.tsx": "the scope bar under the frame's bar; clears the notch only when embedded",
  "screens/CameraDetailScreen.tsx": "fill mode: a picture that owns the window",
};

/** Where `insets.top` may be spent in a screen or component: no frame bar there. */
const INSETS_TOP_ALLOWED: Readonly<Record<string, string>> = {
  "screens/CameraDetailScreen.tsx": "immersive camera picture",
  "screens/GridViewScreen.tsx": "immersive grid wall and its floating back over the non-wall states",
  "screens/LoginScreen.tsx": "sign-in, before any shell exists",
  "screens/settings/LogsModal.tsx": "a full-screen modal",
  "components/ScreenHeader.tsx": "the unframed bar (via useScreenTopInset)",
  "media/MediaMovieScreen.tsx": "media page: no frame bar (media is not framed)",
  "media/MediaSeriesScreen.tsx": "media page: no frame bar (media is not framed)",
  "media/MediaPlayerScreen.tsx": "player over the picture",
  "media/components/MediaTopBar.tsx": "the media pages' own bar (media is not framed)",
  "media/components/MediaCastRow.tsx": "media detail layout under the media top bar",
  "media/components/MediaSeriesInfoSheet.tsx": "a sheet's own top edge",
  "apps/ShellRail.tsx": "the shell's own rail",
  "apps/ShellStrip.tsx": "the shell's own web strip",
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

/** Where a ‹ / ← glyph may be a control outside the shell: paging, in-panel back, unframed media. */
const CHEVRON_ALLOWED: Readonly<Record<string, string>> = {
  "components/ui/CarouselPager.tsx": "pager: previous page",
  "components/ui/MonthCalendar.tsx": "calendar: previous month",
  "components/camera/PtzControls.tsx": "pan left",
  "components/camera/theater/TimelineToolbarInline.tsx": "timeline toolbar: step back inside the picture's chrome",
  "components/camera/theater/TimelinePanelHost.tsx": "back inside a timeline panel over the picture",
  "components/camera/accessory-panel/CameraAccessoryPanel.tsx": "back inside an accessory panel",
  "components/camera/clips/ClipStageView.tsx": "clip stage: previous clip",
  "components/device-value-picker/DeviceValueSheet.tsx": "drill-up inside a sheet",
  "components/events/track/TrackDetailView.tsx": "track detail: previous track inside the modal",
  "screens/CameraDetailScreen.tsx": "immersive camera: its own chrome over the picture",
  "screens/retrain/editor/RetrainEditorScreen.tsx": "previous-frame ACTION, not a back",
  "media/MediaMovieScreen.tsx": "media page: no frame bar (media is not framed)",
  "media/MediaSeriesScreen.tsx": "media page: no frame bar (media is not framed)",
  "media/MediaPlayerScreen.tsx": "player over the picture",
  "media/MediaPlayerBars.tsx": "player chrome over the picture",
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

  it("the shell's Back is the one chevron: ShellStrip and the grid chip draw ShellBackButton", () => {
    expect(readFileSync(path.join(SRC, "apps/ShellStrip.tsx"), "utf8")).toContain("<ShellBackButton");
    expect(readFileSync(path.join(SRC, "screens/GridViewScreen.tsx"), "utf8")).toContain("<ShellBackButton");
  });
});
