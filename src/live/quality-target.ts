/**
 * quality-target — map a user-facing stream-quality hint to a `WebrtcTarget`.
 *
 * This file used to RECONCILE two scales. The settings store said
 * `'auto'|'high'|'mid'|'low'` and per-grid options said
 * `'auto'|'high'|'medium'|'low'`, and the translation lived here so that
 * nothing downstream had to know there were two. That was the wrong place for
 * it: a translation at the boundary is what lets a second spelling survive
 * upstream forever. The operator retired it on 2026-09-02 — there is ONE scale,
 * {@link StreamQuality}, and it is the system's `CamProfileSchema` plus `auto`.
 *
 * So all this does now is the one thing that genuinely is a mapping: `auto` is
 * not a tier the broker can be asked for — plus the remote-route clamp on
 * `auto`: off the LAN / loopback an `auto` ask is pinned to `low` (recorded
 * playback and the live edge share the target). An EXPLICIT pick (high / mid /
 * low) is never clamped: the operator chose it, and the broker's "served lower"
 * notice reports it if the link cannot carry it.
 *
 * A hub that decides "Automatic" itself (`use-auto-by-hub.ts`) is asked for it on every route: no clamp then.
 */
import { isLocalRouteChannel, type RouteChannel } from '../connection/route-channel.js'
import type { StreamQuality } from '../store/settings-store.js'
import type { WebrtcTarget } from './signaling-types.js'

/**
 * Does the remote-route clamp apply? Only to `auto`, and only off the local
 * network — a concrete profile is the operator's explicit pick and passes
 * through on every route (`classifyHost` can call an unadvertised hostname
 * `public`, so a clamp on explicit picks silently overrode them).
 */
export function isRemoteClamped(quality: StreamQuality, channel: RouteChannel, autoByHub = false): boolean {
  return !autoByHub && quality === 'auto' && !isLocalRouteChannel(channel)
}

/**
 * The quality the player may ASK for on this route.
 *
 * `auto` off the local network is pinned to `low` — not left adaptive.
 * Adaptive enters on low and then climbs from a downlink probe; on a tunnel
 * that climb is exactly the bandwidth waste this clamp exists to prevent. An
 * explicit profile is returned as picked. The stored preference is untouched.
 */
export function qualityForRoute(quality: StreamQuality, channel: RouteChannel, autoByHub = false): StreamQuality {
  return isRemoteClamped(quality, channel, autoByHub) ? 'low' : quality
}

/** 'auto' → adaptive (the broker picks the tier); any profile → that profile,
 *  verbatim. Pure — safe to call from render (wrap in `useMemo` to keep the
 *  returned object reference stable across renders). */
export function qualityToTarget(quality: StreamQuality): WebrtcTarget {
  if (quality === 'auto') return { kind: 'adaptive' }
  return { kind: 'profile', profile: quality }
}

/** Preference → broker target, after the remote-route clamp on `auto`. */
export function qualityToTargetForRoute(
  quality: StreamQuality,
  channel: RouteChannel,
  autoByHub = false,
): WebrtcTarget {
  return qualityToTarget(qualityForRoute(quality, channel, autoByHub))
}
