/**
 * settings-segments — the segment contract of the shell's General settings screen
 * (`/general-settings`), factored out as a pure (RN-free) module so it is unit testable.
 *
 * The Viewer's Settings tab holds ONLY the viewer's own settings (stream defaults, the timeline,
 * the highlight, the camera list: `ViewingSegment`), so it has no segments. What every app
 * shares lives in the shell's General settings, in two segments:
 *
 *   • App      — set once at install: theme, language, haptics, settings
 *                profiles, version and updates.
 *   • Advanced — the diagnostic and destructive end: network routes, debug
 *                and logs, export / clear cache / reset.
 *
 * (Account — who is signed in, how they sign in, the hubs, tokens, sessions
 * and "This device" — is the shell's `/account`, D1102.)
 *
 * The segment last shown is kept for the SESSION only (`device-settings-store`,
 * an ephemeral field): a new launch opens on the default.
 */
import type { SegmentOption } from '../../components/ui/SegmentedControl.js'

export type SettingsSegmentKey = 'app' | 'advanced'

export const SETTINGS_SEGMENT_ORDER: readonly SettingsSegmentKey[] = [
  'app',
  'advanced',
]

/** Shown on a device that never picked one. */
export const DEFAULT_SETTINGS_SEGMENT: SettingsSegmentKey = 'app'

export const SETTINGS_SEGMENT_LABEL_KEYS: Readonly<Record<SettingsSegmentKey, string>> = {
  app: 'v2.settings.segments.app',
  advanced: 'v2.settings.segments.advanced',
}

export function buildSettingsSegments(
  t: (key: string) => string,
): readonly SegmentOption<SettingsSegmentKey>[] {
  return SETTINGS_SEGMENT_ORDER.map((value) => ({ value, label: t(SETTINGS_SEGMENT_LABEL_KEYS[value]) }))
}
