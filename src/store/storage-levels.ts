// i18n-ok-file: a developer registry of persisted keys; `what` is documentation, never drawn
/**
 * EVERY key this app persists, and the level it lives at — the one registry
 * (operator decision 2026-10-21: two levels, each setting in exactly one).
 *
 *   device   never leaves this install: servers and tokens, the device
 *            certificate's bookkeeping, per-camera and per-grid quality / audio /
 *            layout, debug mode, overlay size, favourites, the last camera,
 *            what's-new, caches — and the screen-, network- and
 *            hardware-dependent half of the settings document
 *   account  per user, per hub: the local CACHE of the account copy the hub
 *            keeps (`account/account-settings-sync.ts`), one per hub
 *   retired  removed by a migration and never written again
 *
 * `per-hub` keys are stored as `<key>@<serverId>` (`server-scope.ts`);
 * `prefix` keys are a family whose tail is an id or a URL.
 *
 * `__tests__/storage-levels.spec.ts` scans the source for storage-key literals
 * and fails on one that is not declared here — a new persisted key cannot ship
 * without somebody deciding its level.
 */

export type StorageLevel = 'device' | 'account' | 'retired'

export type StorageKeyMatch = 'exact' | 'per-hub' | 'prefix'

export interface StorageKeyLevel {
  readonly key: string
  readonly match: StorageKeyMatch
  readonly level: StorageLevel
  /** What lives there, in a few words. */
  readonly what: string
}

export const STORAGE_KEY_LEVELS: readonly StorageKeyLevel[] = [
  // ── account: the per-hub caches of the account namespaces ──────────────────
  { key: '@dominevo/v2/settings-account', match: 'per-hub', level: 'account', what: 'settings, account half (viewer.app)' },
  { key: 'v2.language', match: 'per-hub', level: 'account', what: 'app language (viewer.app)' },
  { key: 'dominevo.v2.reel-filter', match: 'per-hub', level: 'account', what: 'Recent reel filter (viewer.app)' },
  { key: 'dominevo.v2.wall-spans', match: 'per-hub', level: 'account', what: 'tile sizes of the derived walls (viewer.grids)' },
  { key: 'dominevo.v2.widget-designs', match: 'per-hub', level: 'account', what: 'widget designs (viewer.widgets)' },
  { key: 'dominevo.v2.system-widgets', match: 'per-hub', level: 'account', what: 'system widgets (viewer.system-widgets)' },
  { key: 'dominevo.v2.reel-highlight', match: 'per-hub', level: 'account', what: 'reel highlight (viewer.app)' },
  { key: 'dominevo.v2.events-filter', match: 'per-hub', level: 'account', what: 'events parked rows (viewer.app)' },
  { key: 'dominevo.v2.app-prefs', match: 'per-hub', level: 'account', what: 'order and hidden apps of the shell (viewer.app)' },
  { key: '@dominevo/v2/camera-prefs', match: 'per-hub', level: 'account', what: 'camera names, order, highlight, sources (viewer.cameras); own value and controls of a row (viewer.rows)' },
  { key: 'dominevo.v2.overlay-config', match: 'per-hub', level: 'account', what: 'the one global overlay document (viewer.app)' },
  // One list; every grid carries its hub (`Grid.serverId`).
  { key: '@dominevo/v2/grids', match: 'exact', level: 'account', what: 'grid definitions, incl. per-orientation tile spans (viewer.grids)' },

  // ── device ─────────────────────────────────────────────────────────────────
  { key: '@dominevo/v2/settings', match: 'exact', level: 'device', what: 'settings, device half' },
  { key: '@dominevo/v2/device-settings', match: 'exact', level: 'device', what: 'debug mode, overlay size, OTA update track override (beta/stable)' },
  { key: 'dominevo.v2.camera-proof-strikes', match: 'exact', level: 'device', what: 'whether the camera page trial closed the app (camera-proof/trial.ts)' },
  { key: '@dominevo/v2/app-switcher', match: 'exact', level: 'device', what: 'last app used (and per server), and the open-at-launch choice' },
  { key: '@dominevo/v2/install-id', match: 'exact', level: 'device', what: 'this install\'s id on account writes' },
  { key: '@dominevo/v2/wall-panel', match: 'exact', level: 'device', what: 'the Wall timeline panel size (width in landscape, height in portrait)' },
  { key: '@dominevo/v2/grid-local', match: 'exact', level: 'device', what: 'per-grid layout (per orientation), audio, tier' },
  { key: '@dominevo/v2/camera-local', match: 'per-hub', level: 'device', what: 'per-camera tier, audio memory' },
  { key: 'dominevo.camera-favourites.v1', match: 'per-hub', level: 'device', what: 'favourite cameras' },
  { key: 'dominevo.watch-favourites-applied.v1', match: 'per-hub', level: 'device', what: 'the last watch favourites edits applied' },
  { key: 'dominevo.watch-pairing-outcome.v1', match: 'per-hub', level: 'device', what: 'the last Apple Watch pairing outcome' },
  { key: '@dominevo/v2/last-camera', match: 'per-hub', level: 'device', what: 'the camera last watched' },
  { key: '@dominevo/v2/wall-last-grid', match: 'per-hub', level: 'device', what: 'the grid the Wall last showed' },
  { key: 'dominevo.v2.live-hub-word', match: 'per-hub', level: 'device', what: 'what the hub said last that its live connection can do' },
  { key: '@dominevo/v2/account-sync', match: 'per-hub', level: 'device', what: 'account sync bookkeeping' },
  { key: 'dominevo.v2.person-left', match: 'per-hub', level: 'device', what: 'whose data is still here after his session ended' },
  { key: 'dominevo.v2.widgets-left', match: 'per-hub', level: 'device', what: 'the native widgets could not be made to forget the person before; tried again at the next start or sign-in' },
  { key: 'dominevo.v2.hub-cookie-left', match: 'exact', level: 'device', what: 'web: the ids of the signed-out sessions whose cookie the hub has not cleared yet; tried again before it is next used' },
  { key: '@dominevo/v2/detection-hold-seeded', match: 'per-hub', level: 'device', what: 'the one-time seed of the global detection hold from per-camera values' },
  // The Library pages' filter bars, one per section (`library-filters.ts`,
  // `events-filter-store.ts`); per hub because camera ids are.
  { key: 'dominevo.v2.library-filter.events', match: 'per-hub', level: 'device', what: 'Events filter bar (cameras, classes, marks)' },
  { key: 'dominevo.v2.library-filter.faces', match: 'per-hub', level: 'device', what: 'People filter bar and sort' },
  { key: 'dominevo.v2.library-filter.plates', match: 'per-hub', level: 'device', what: 'Plates filter bar and sort' },
  { key: 'dominevo.v2.library-filter.retrain', match: 'per-hub', level: 'device', what: 'Retrain camera and collection' },
  { key: 'dominevo.v2.library-filter.timeline', match: 'per-hub', level: 'device', what: 'Library timeline cameras' },
  { key: 'dominevo.v2.calendar-prefs', match: 'per-hub', level: 'device', what: 'Calendar app: hidden calendars, colour per calendar, last view, phone month mode' },
  { key: 'dominevo.v2.jog-level', match: 'exact', level: 'device', what: 'the jump of the playback bar ↺ / ↻ buttons (1 s … 1 min)' },
  { key: 'dominevo.v2.shell-rail', match: 'exact', level: 'device', what: 'shell rail expanded (names) or collapsed' },
  { key: 'dominevo.v2.ondemand-player', match: 'exact', level: 'device', what: 'on-demand player box' },
  { key: 'dominevo.v2.whats-new.seen', match: 'exact', level: 'device', what: "what's-new seen" },
  { key: 'dominevo.v2.native-release.prompted', match: 'exact', level: 'device', what: 'native release prompt seen' },
  { key: 'dominevo.v2.notification-push-token', match: 'exact', level: 'device', what: 'native APNs device token' },
  { key: 'dominevo.v2.walkie-watch-registration', match: 'exact', level: 'device', what: 'the watch walkie call token and wake public key, as the watch last sent them' },
  { key: 'dominevo.v2.notifications-enabled', match: 'exact', level: 'device', what: 'receive notifications on this device' },
  { key: 'dominevo.v2.doorbell-calls-enabled', match: 'exact', level: 'device', what: 'this Android phone rings for the doorbell' },
  { key: 'dominevo.v2.push-registration', match: 'exact', level: 'device', what: 'which device id and APNs token the push registration was made for (no secret)' },
  { key: 'dominevo.v2.push-registration@', match: 'prefix', level: 'device', what: 'per-server push registration meta: device id, APNs token, key fingerprint (no secret)' },
  { key: 'dominevo.v2.push-registration-hubs', match: 'exact', level: 'device', what: 'which servers hold a push registration meta' },
  { key: 'dominevo.v2.push-registration-to-revoke', match: 'exact', level: 'device', what: 'push registrations whose hub or relay revoke is still owed (ids only, no secret)' },
  { key: 'dominevo.v2.call-token-debts', match: 'exact', level: 'device', what: 'call tokens still to be taken back at a relay after a sign-out (ids and relay address, no secret)' },
  { key: 'dominevo.v2.signing-out', match: 'exact', level: 'device', what: 'sign-outs under way (server ids, no secret), so that the next start finishes one the app died during' },
  { key: 'dominevo.v2.call-token-withdrawn', match: 'exact', level: 'device', what: 'which servers must be sent the call token again at the next sign-in' },
  { key: 'dominevo.v2.installation-id', match: 'exact', level: 'device', what: 'this install\'s random id the hub and relay bind a push registration to (no secret)' },
  { key: 'dominevo.v2.push-kit-log-cursor', match: 'exact', level: 'device', what: 'timestamp of the last native push log line forwarded' },
  { key: 'dominevo.v2.debug-status', match: 'exact', level: 'device', what: 'debug status read-outs' },
  { key: '@dominevo/v2/face-suggestion-dismissed', match: 'exact', level: 'device', what: 'dismissed face suggestions' },
  { key: 'v2.theme', match: 'exact', level: 'device', what: 'theme' },
  { key: 'v2.servers', match: 'exact', level: 'device', what: 'saved servers' },
  { key: 'v2.activeServerId', match: 'exact', level: 'device', what: 'active server' },
  { key: 'v2.lastServerUrl', match: 'exact', level: 'device', what: 'last attempted server URL' },
  { key: 'v2.migratedHubUrls', match: 'exact', level: 'device', what: 'hub addresses carried over from the old desktop viewer' },
  { key: 'v2.endpoints.', match: 'prefix', level: 'device', what: 'per-server endpoint cache' },
  { key: 'v2.pinnedRoute.', match: 'prefix', level: 'device', what: 'per-server pinned route' },
  { key: 'v2.token.', match: 'prefix', level: 'device', what: 'per-server session token (secure store)' },
  { key: 'v2.refresh.', match: 'prefix', level: 'device', what: 'per-server refresh token (secure store)' },
  { key: 'v2.retrykey.', match: 'prefix', level: 'device', what: 'per-server retry key of a session refresh under way (secure store)' },
  { key: 'v2.retrykeymisses.', match: 'prefix', level: 'device', what: 'how often that retry key could not be read, per server (no secret)' },
  { key: 'v2.heldsession.', match: 'prefix', level: 'device', what: 'a removed server\'s session and the retry key of its renewal, kept until its push revoke is answered (secure store)' },
  { key: 'v2.hubLoginBounced', match: 'exact', level: 'device', what: 'hub login bounce flag (web session)' },
  { key: 'dominevo.runtime.exit-marker.v1', match: 'exact', level: 'device', what: 'last runtime exit' },
  { key: 'dominevo.activity.v1.', match: 'prefix', level: 'device', what: 'per-server activity list' },
  { key: 'dominevo.activity.hub-ack.v1.', match: 'prefix', level: 'device', what: 'per-server: the hub finished jobs already looked at' },
  { key: 'v2.cache.cameras.', match: 'prefix', level: 'device', what: 'camera list cache' },
  { key: 'dominevo.v2.app-list', match: 'per-hub', level: 'device', what: 'the apps the hub last answered, per language, and the user it answered (cleared with the person)' },
  { key: 'dominevo.v2.app-places', match: 'per-hub', level: 'device', what: 'the page, the screen or the places it names itself (useKitPlace) each app was left on, and the user who left it (cleared with the person)' },
  { key: 'dominevo.v2.app-builds', match: 'exact', level: 'device', what: 'which copy of each hub app is proven and which one opens at the next start' },
  { key: 'dominevo.v2.app-endings', match: 'exact', level: 'device', what: 'the app on screen when the last run ended, and how often in a row that went badly' },
  { key: '@dominevo/v2/cache/', match: 'prefix', level: 'device', what: 'data cache' },
  { key: '@dominevo/v2/snapshot/', match: 'prefix', level: 'device', what: 'snapshot cache' },

  // ── retired ────────────────────────────────────────────────────────────────
  { key: 'v2.token', match: 'exact', level: 'retired', what: 'the pre-switcher single token (read once, deleted)' },
  { key: 'v2.settingsTemplateLink', match: 'exact', level: 'retired', what: 'settings-template link (mechanism deleted)' },
  { key: 'dominevo.v2.nc-rules-strip', match: 'exact', level: 'retired', what: 'Rules strip tab (ephemeral now)' },
  { key: 'dominevo.v2.device-picker.group-by', match: 'per-hub', level: 'retired', what: 'device picker grouping (the picker that offered it was replaced)' },
  // ── device: personal-device reporting (this phone's own switches; never synced) ─────
  // A plugin app's own entries (`useKitStorage`): the key carries the hub AND the user, `<hub>:<user>:<namespace>:<key>`.
  { key: 'dominevo.v2.kit-storage.', match: 'prefix', level: 'device', what: 'a plugin app\'s own entries, per hub and signed-in user (useKitStorage)' },
  { key: 'dominevo.v2.kit-hub-storage.', match: 'prefix', level: 'device', what: 'a plugin app\'s own entries, per hub (useKitHubStorage)' },
  { key: 'dominevo.v2.kit-files-left', match: 'per-hub', level: 'device', what: 'removed hubs whose plugin-app files are still to be deleted (useKitFiles)' },
  { key: 'dominevo.v2.assistant-settings.', match: 'prefix', level: 'device', what: 'the assistant: on or off and where it works, per hub and signed-in user' },
  { key: 'dominevo.v2.assistant-consent.', match: 'prefix', level: 'device', what: 'the assistant: whom the person agreed to send texts and photos to, with the names of conversations and the ids of photos, per hub and signed-in user; deleted when another person signs in or the hub is removed' },
  { key: 'dominevo.v2.personal-device', match: 'per-hub', level: 'device', what: 'personal-device reporting settings of this phone, per hub' },
  { key: 'dominevo.v2.personal-device.trail', match: 'per-hub', level: 'device', what: 'positions of this phone the hub has not accepted yet, and which of them iOS is uploading, per hub' },
  { key: 'dominevo.v2.personal-device.proven-address', match: 'per-hub', level: 'device', what: 'public addresses of the hub that answered as a hub: an upload by iOS may go there (no secret)' },
  { key: 'dominevo.v2.personal-device.delivery', match: 'per-hub', level: 'device', what: 'counts of the background position delivery since the last log line, per hub' },
  { key: 'dominevo.v2.personal-device.active-hub', match: 'exact', level: 'device', what: 'the hub whose personal-device settings a background wake uses' },
  { key: 'dominevo.v2.personal-device.delivery-owner', match: 'exact', level: 'device', what: 'the hub the background position delivery was last started for, and since when' },
  { key: 'dominevo.v2.personal-device.clear-pending', match: 'exact', level: 'device', what: 'hubs whose personal-device data a sign-out could not delete completely yet' },
]

/** The declared level of a stored key (scoped, prefixed or exact); `undefined` = undeclared. */
export function storageLevelOf(key: string): StorageKeyLevel | undefined {
  return STORAGE_KEY_LEVELS.find((entry) => {
    switch (entry.match) {
      case 'exact':
        return key === entry.key
      case 'per-hub':
        return key === entry.key || key.startsWith(`${entry.key}@`)
      case 'prefix':
        return key.startsWith(entry.key)
    }
  })
}
