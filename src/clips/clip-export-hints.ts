/**
 * clip-export-hints — where the "Save clip" dialog says a finished export is
 * collected from.
 *
 * The export is a file on the hub; the dialog never hands it over, it names
 * the place that does. That place is the Library's Media section while it is
 * offered (`FEATURE_FLAGS.mediaLibrary`), and the Activity list otherwise:
 * every export this dialog starts is added there, with Download and Share.
 * Naming a section the app does not show would send the operator nowhere.
 */
import { FEATURE_FLAGS, type FeatureFlags } from '../app/feature-flags.js'
import { mediaSectionOffered } from '../screens/library-sections.js'

export interface ClipExportHintKeys {
  /** Under the quality options, before the export starts. */
  readonly pick: string
  /** Under "Ready", once the hub has rendered the file. */
  readonly ready: string
}

const LIBRARY_HINTS: ClipExportHintKeys = {
  pick: 'v2.clips.export.pickHint',
  ready: 'v2.clips.export.readyHint',
}

const ACTIVITY_HINTS: ClipExportHintKeys = {
  pick: 'v2.clips.export.pickHintActivity',
  ready: 'v2.clips.export.readyHintActivity',
}

export function clipExportHintKeys(flags: FeatureFlags = FEATURE_FLAGS): ClipExportHintKeys {
  return mediaSectionOffered(flags) ? LIBRARY_HINTS : ACTIVITY_HINTS
}
