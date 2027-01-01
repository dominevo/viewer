/** Modules `module-state.mjs` reports and a second copy of which is still harmless: why, for each. */
const CONSTANT = 'the call builds a constant from constants'
const CACHE = 'a cache of a pure read; a second one costs a second read'

export const OWN_COPIES = new Map([
  ['src/accessories/accessory-icon-keys.ts', CONSTANT],
  ['src/components/remote/app-brand-icons.ts', CONSTANT],
  ['src/timeline/thumb-frame.tsx', CONSTANT],
  ['src/components/camera/theater/HeatmapBar.tsx', CONSTANT],
  ['src/components/camera/theater/TimelinePlaybackBar.tsx', CONSTANT],
  ['src/components/camera/theater/playback-bar-fit.ts', CONSTANT],
  ['src/timeline/timeline-scale-tokens.ts', CONSTANT],
  ['src/components/camera/theater/TimelineCompactBar.tsx', CONSTANT],
  ['src/components/camera/theater/TimelineOverlayPanel.tsx', CONSTANT],
  ['src/components/notifications/rule-editor.ts', CONSTANT],
  ['src/components/ui/GlassSurface.tsx', 'the native view classes come from the shared packages'],
  ['modules/live-picture/src/index.ts', 'the native view class comes from the shared packages'],
  ['src/live/native-live-picture.ts', CACHE],
  ['src/data/nc-alarm.ts', CONSTANT],
  ['src/data/nc-target-instances.ts', CONSTANT],
  ['src/data/notification-center.ts', CONSTANT],
  ['src/data/track-media-groups.ts', CONSTANT],
  ['src/device-page/kind-schemas.ts', CONSTANT],
  ['src/lib/date-locale.ts', CONSTANT],
  ['src/store/reel-highlight.ts', CONSTANT],
  ['src/theme/motion.ts', CONSTANT],
  ['src/device-levels/RowMeasure.tsx', CONSTANT],
  ['src/device-cert/sha256.ts', CONSTANT],
  ['src/data/event-label-vocabulary.ts', CACHE],
])

/** Classes of copied packages the bundle tests with `instanceof`, and why its own copy is enough. */
export const PACKAGE_CLASSES = new Map([
  ['TRPCClientError', 'tested only where tRPC wraps an error: one of the shell is wrapped once more; our code reads its `code`'],
  ['_OverloadYield', 'a helper Babel writes into generators, made and tested in the same file'],
  ['n', 'the parameter of the check Babel writes into a class that must be called with `new`'],
])
