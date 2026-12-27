/**
 * viewer-features — which named features this session holds.
 *
 * A person on the hub is an admin or a viewer. A viewer reaches its devices
 * and, on top, the features an admin switched on for it one at a time
 * (`auth.me.scope.features`, the hub's effective feature ids): face assignment, plate assignment, retrain,
 * scenes, media. An admin holds every feature. A session the hub calls `scoped` is a
 * person not yet converted to a role; it holds none, which is exactly what it
 * had before features existed (those surfaces were admin-only).
 *
 * Unknown fails CLOSED here, like `useIsAdmin`: while `auth.me` is in flight,
 * or on a hub too old to send a role, no feature surface is drawn. A gallery
 * the hub then refuses is worse than one that appears a moment later.
 *
 * Pure — no React, no I/O. The React binding is `useGrantedFeatures` /
 * `useHasFeature` in `data/use-me.ts`.
 */

/**
 * The feature ids this build gates on — the hub's catalog ids (planning#921).
 * A `Record` below keeps the list and the type in step, and an id a newer hub
 * sends that this build does not know is dropped by {@link isViewerFeatureId}
 * instead of being trusted.
 */
export type ViewerFeatureId =
  | 'analytics.faces'
  | 'analytics.plates'
  | 'analytics.retrain'
  | 'analytics.scenes'
  | 'calendars.edit'
  | 'calendars.view'
  | 'device.remote'
  | 'media.library'

const KNOWN_FEATURES: Readonly<Record<ViewerFeatureId, true>> = {
  'analytics.faces': true,
  'analytics.plates': true,
  'analytics.retrain': true,
  'analytics.scenes': true,
  'calendars.edit': true,
  'calendars.view': true,
  'device.remote': true,
  'media.library': true,
}

/**
 * The ids a hub from before feature permissions sends (`role: 'viewer'` plus
 * a `features` list of these). Mapped, not dropped, so a rollout where the
 * viewer updates first keeps gating correctly.
 */
const LEGACY_FEATURE_IDS: Readonly<Record<string, ViewerFeatureId>> = {
  'face-assignment': 'analytics.faces',
  'plate-assignment': 'analytics.plates',
  retrain: 'analytics.retrain',
  scenes: 'analytics.scenes',
  media: 'media.library',
}

export function isViewerFeatureId(value: unknown): value is ViewerFeatureId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(KNOWN_FEATURES, value)
}

function legacyFeatureId(value: unknown): ViewerFeatureId | null {
  if (typeof value !== 'string' || !Object.prototype.hasOwnProperty.call(LEGACY_FEATURE_IDS, value)) return null
  return LEGACY_FEATURE_IDS[value] ?? null
}

/** Every feature, in catalog order — what an admin holds. */
export const ALL_VIEWER_FEATURES: readonly ViewerFeatureId[] = Object.keys(KNOWN_FEATURES).filter(isViewerFeatureId)

/** No feature — an unknown session, a token session, a person granted none. */
export const NO_VIEWER_FEATURES: readonly ViewerFeatureId[] = []

/**
 * The session's role as the hub states it (`auth.me.scope.role`): `grants` is
 * a person on the hub with feature permissions, `viewer` the same person on a
 * hub from before them.
 */
export type SessionRole = 'admin' | 'grants' | 'viewer' | 'scoped'

export function isSessionRole(value: unknown): value is SessionRole {
  return value === 'admin' || value === 'grants' || value === 'viewer' || value === 'scoped'
}

/** Whether the role's row carries a `features` list. */
export function roleCarriesFeatures(role: SessionRole): boolean {
  return role === 'grants' || role === 'viewer'
}

/**
 * Keep the known feature ids of a wire list (an old hub's ids mapped to the
 * new ones), in their wire order, once each. App roots (`app:<id>`) and ids
 * this build does not know are dropped.
 */
export function parseViewerFeatures(raw: unknown): readonly ViewerFeatureId[] {
  if (!Array.isArray(raw)) return NO_VIEWER_FEATURES
  const out: ViewerFeatureId[] = []
  for (const entry of raw) {
    const id = isViewerFeatureId(entry) ? entry : legacyFeatureId(entry)
    if (id !== null && !out.includes(id)) out.push(id)
  }
  return out
}

/**
 * The ids of a wire list this build does not gate on: features newer than the app. Its own surfaces never read them; a
 * plugin app, which comes from the hub and may be newer than this build, asks for them by name ({@link holdsFeatureId}).
 */
export function parseOtherFeatures(raw: unknown): readonly string[] {
  if (!Array.isArray(raw)) return []
  const ids = raw.filter((entry): entry is string => typeof entry === 'string' && !entry.startsWith('app:'))
  return [...new Set(ids)].filter((id) => !isViewerFeatureId(id) && legacyFeatureId(id) === null)
}

/** The two fields of the session the feature answer is read from. */
export interface FeatureSessionInput {
  /** `auth.me.isAdmin`, present on every hub. */
  readonly isAdmin: boolean
  /** The parsed scope; `null` on a hub that sends none. */
  readonly scope: {
    readonly role: SessionRole
    readonly features: readonly ViewerFeatureId[]
    /** {@link parseOtherFeatures}. */
    readonly otherFeatures?: readonly string[]
  } | null
}

/**
 * The features a session holds. `undefined` / `null` is an unanswered
 * `auth.me` and holds none. An admin — by the top-level flag OR the scope's
 * role — holds all of them; a viewer holds what its row lists; anyone else
 * holds none.
 */
export function grantedFeatures(session: FeatureSessionInput | null | undefined): readonly ViewerFeatureId[] {
  if (session === null || session === undefined) return NO_VIEWER_FEATURES
  if (session.isAdmin || session.scope?.role === 'admin') return ALL_VIEWER_FEATURES
  if (session.scope !== null && roleCarriesFeatures(session.scope.role)) return session.scope.features
  return NO_VIEWER_FEATURES
}

export function holdsFeature(granted: readonly ViewerFeatureId[], feature: ViewerFeatureId): boolean {
  return granted.includes(feature)
}

/** Whether the session holds a feature named by a plugin app, known to this build or not. An admin holds every one. */
export function holdsFeatureId(session: FeatureSessionInput | null | undefined, feature: string): boolean {
  if (session === null || session === undefined) return false
  if (session.isAdmin || session.scope?.role === 'admin') return true
  if (isViewerFeatureId(feature)) return grantedFeatures(session).includes(feature)
  return session.scope !== null && roleCarriesFeatures(session.scope.role) && (session.scope.otherFeatures ?? []).includes(feature)
}
