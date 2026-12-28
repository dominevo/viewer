/**
 * shell-core — what the camera page asks of the shell when it runs as a bundle (planning#909, stage 4, a proof).
 *
 * Only for that bundle: never in the plugin host's registry, so no addon can ask for it. `SHELL_MODULES` are our
 * own modules that hold state (a store, a context, a registry), or a class that `instanceof` compares: a second copy
 * would be a second truth.
 * `SHELL_PACKAGES` are the packages with native code or state that the plugin registry does not offer.
 * `scripts/camera-proof/build.mjs` reads both lists from this file. Each entry loads on its first `require`.
 */
// These have one file for `import` and another for `require`: required below, they would be a second copy, of the
// translations with no language in it, of the schemas with their whole start-up cost again.
import * as DominevoTypes from '@dominevo/types/client'
import * as I18next from 'i18next'
import * as ReactI18next from 'react-i18next'
import * as Zod from 'zod'

export type ShellModules = Readonly<Record<string, () => unknown>>

export const SHELL_CORE_PREFIX = '@dominevo/shell-core/'

export const SHELL_MODULES: ShellModules = {
  'shared/palette': () => require('../../shared/palette.js'),
  'activity/activity-instance': () => require('../activity/activity-instance.js'),
  'app/ServerProvider': () => require('../app/ServerProvider.js'),
  'app/i18n': () => require('../app/i18n.js'),
  'apps/app-store': () => require('../apps/app-store.js'),
  'apps/catalog-icon-component': () => require('../apps/catalog-icon-component.js'),
  'apps/place-memory': () => require('../apps/place-memory.js'),
  'auth/forbidden': () => require('../auth/forbidden.js'),
  'auth/unauthorized-signal': () => require('../auth/unauthorized-signal.js'),
  'camera-proof/camera-page-measures': () => require('./camera-page-measures.js'),
  'clips/clip-still-lane': () => require('../clips/clip-still-lane.js'),
  'clips/clip-still-memory': () => require('../clips/clip-still-memory.js'),
  'components/camera/overlay/OverlayFrame': () => require('../components/camera/overlay/OverlayFrame.js'),
  'components/camera/snapshot-paint-log': () => require('../components/camera/snapshot-paint-log.js'),
  'components/camera/theater/TimelineScaleProvider': () => require('../components/camera/theater/TimelineScaleProvider.js'),
  'components/camera/theater/TimelineScroller': () => require('../components/camera/theater/TimelineScroller.js'),
  'components/device-value-picker/recent-devices-store': () => require('../components/device-value-picker/recent-devices-store.js'),
  'components/ui/DialogHost': () => require('../components/ui/DialogHost.js'),
  'components/ui/IconButtonGroup': () => require('../components/ui/IconButtonGroup.js'),
  'components/ui/control-drag-lock': () => require('../components/ui/control-drag-lock.js'),
  'connection/ConnectionProvider': () => require('../connection/ConnectionProvider.js'),
  'connection/boot-timeline': () => require('../connection/boot-timeline.js'),
  'connection/trusted-origins': () => require('../connection/trusted-origins.js'),
  'connection/use-route-channel': () => require('../connection/use-route-channel.js'),
  'data/CameraBadgesProvider': () => require('../data/CameraBadgesProvider.js'),
  'data/SnapshotOverviewProvider': () => require('../data/SnapshotOverviewProvider.js'),
  'data/app-list-cache': () => require('../data/app-list-cache.js'),
  'data/camera-list-cache': () => require('../data/camera-list-cache.js'),
  'data/camera-order-boot': () => require('../data/camera-order-boot.js'),
  'data/face-query-keys': () => require('../data/face-query-keys.js'),
  'data/query-deadline': () => require('../data/query-deadline.js'),
  'data/snapshot-file-system': () => require('../data/snapshot-file-system.js'),
  'data/use-recording': () => require('../data/use-recording.js'),
  'data/use-recording-provider-plan': () => require('../data/use-recording-provider-plan.js'),
  'device-embed/device-card-session': () => require('../device-embed/device-card-session.js'),
  'device-embed/device-embed-timing': () => require('../device-embed/device-embed-timing.js'),
  'device-levels/level-client': () => require('../device-levels/level-client.js'),
  'device-levels/row-arm-scope': () => require('../device-levels/row-arm-scope.js'),
  'device-levels/tile-wire': () => require('../device-levels/tile-wire.js'),
  'device-page/feed-memory': () => require('../device-page/feed-memory.js'),
  'events/events-feed-registry': () => require('../events/events-feed-registry.js'),
  'grid-embed/embed-url': () => require('../grid-embed/embed-url.js'),
  'hero/row-arm': () => require('../hero/row-arm.js'),
  'hooks/use-web-fullscreen': () => require('../hooks/use-web-fullscreen.js'),
  'intercom/use-intercom': () => require('../intercom/use-intercom.js'),
  'lib/command-error-text': () => require('../lib/command-error-text.js'),
  'lib/framework-catalogs': () => require('../lib/framework-catalogs.js'),
  'lib/haptics-driver': () => require('../lib/haptics-driver.js'),
  'lib/icon-node-for': () => require('../lib/icon-node-for.js'),
  'lib/logger': () => require('../lib/logger.js'),
  'lib/running-work': () => require('../lib/running-work.js'),
  'lib/step-trace': () => require('../lib/step-trace.js'),
  'live/HighlightTonePlayer': () => require('../live/HighlightTonePlayer.js'),
  'live/audio-owners': () => require('../live/audio-owners.js'),
  'live/embed-channel': () => require('../live/embed-channel.js'),
  'live/highlight-sound-host': () => require('../live/highlight-sound-host.js'),
  'live/live-open-intent': () => require('../live/live-open-intent.js'),
  'live/pip-return-clock': () => require('../live/pip-return-clock.js'),
  'live/playback-bus': () => require('../live/playback-bus.js'),
  'live/ready-view/ready-view': () => require('../live/ready-view/ready-view.js'),
  'live/timeline-hand': () => require('../live/timeline-hand.js'),
  'live/use-native-embed-source': () => require('../live/use-native-embed-source.js'),
  'navigation/bottom-nav-inset': () => require('../navigation/bottom-nav-inset.js'),
  'navigation/shell-top-inset': () => require('../navigation/shell-top-inset.js'),
  'recording/scrub-first-frame': () => require('../recording/scrub-first-frame.js'),
  'shell/admin-frame': () => require('../shell/admin-frame.js'),
  'shell/shell-header-store': () => require('../shell/shell-header-store.js'),
  'store/app-prefs-store': () => require('../store/app-prefs-store.js'),
  'store/camera-local-store': () => require('../store/camera-local-store.js'),
  'store/camera-prefs-store': () => require('../store/camera-prefs-store.js'),
  'store/debug-status-store': () => require('../store/debug-status-store.js'),
  'store/device-settings-store': () => require('../store/device-settings-store.js'),
  'store/events-filter-store': () => require('../store/events-filter-store.js'),
  'store/face-suggestion-dismiss-store': () => require('../store/face-suggestion-dismiss-store.js'),
  'store/grid-store': () => require('../store/grid-store.js'),
  'store/jog-level-store': () => require('../store/jog-level-store.js'),
  'store/language-store': () => require('../store/language-store.js'),
  'store/last-camera-store': () => require('../store/last-camera-store.js'),
  'store/ondemand-player-store': () => require('../store/ondemand-player-store.js'),
  'store/overlay-config-store': () => require('../store/overlay-config-store.js'),
  'store/reel-highlight-store': () => require('../store/reel-highlight-store.js'),
  'store/server-scope': () => require('../store/server-scope.js'),
  'store/settings-store': () => require('../store/settings-store.js'),
  'store/shell-rail-store': () => require('../store/shell-rail-store.js'),
  'store/snapshot-refresh-store': () => require('../store/snapshot-refresh-store.js'),
  'store/stream-debug-store': () => require('../store/stream-debug-store.js'),
  'store/track-flag-overlay-store': () => require('../store/track-flag-overlay-store.js'),
  'store/workspace-store': () => require('../store/workspace-store.js'),
  'theme/theme-provider': () => require('../theme/theme-provider.js'),
}

/** Native code a binary may lack, or state of its own: a missing one fails the proof bundle alone. */
export const SHELL_PACKAGES: ShellModules = {
  '@dominevo/types/client': () => DominevoTypes,
  'zod': () => Zod,
  'expo-battery': () => require('expo-battery'),
  'expo-blur': () => require('expo-blur'),
  'expo-clipboard': () => require('expo-clipboard'),
  'expo-constants': () => require('expo-constants'),
  'expo-crypto': () => require('expo-crypto'),
  'expo-device': () => require('expo-device'),
  'expo-file-system/legacy': () => require('expo-file-system/legacy'),
  'expo-glass-effect': () => require('expo-glass-effect'),
  'expo-linking': () => require('expo-linking'),
  'expo-modules-core': () => require('expo-modules-core'),
  'expo-sharing': () => require('expo-sharing'),
  'expo-status-bar': () => require('expo-status-bar'),
  '@react-native-community/netinfo': () => require('@react-native-community/netinfo'),
  'i18next': () => I18next,
  'react-i18next': () => ReactI18next,
  'react-native-gesture-handler': () => require('react-native-gesture-handler'),
  'react-native-reanimated': () => require('react-native-reanimated'),
  'react-native-svg': () => require('react-native-svg'),
  'react-native-webrtc': () => require('react-native-webrtc'),
  // The page is drawn by a route of the shell, so it uses the shell's router.
  'expo-router': () => require('expo-router'),
  'expo-router/react-navigation': () => require('expo-router/react-navigation'),
}
