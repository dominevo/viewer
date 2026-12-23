/**
 * native-app-link — an old address of an app that moved from a built-in screen to an `rn-plugin` bundle
 * (`/calendar`, `/calendar?target=…`, `/calendar/calendars`, `/intercom`; planning#1475). The app keeps its id, so the
 * hub's catalog says which one the connected hub offers: the bundle opens at the same `target` launch param, the
 * built-in route renders as it always did. Pure rules; `NativeAppLinkGate` executes the answer.
 */
import type { AppCatalog } from './app-catalog.js'
import { pluginEntryPath } from './app-launch-link.js'
import { NATIVE_TARGET_PARAM } from './landing-target.js'

export type NativeAppLinkDecision =
  | { readonly kind: 'wait' }
  /** Render the built-in screen: a native entry, an app the hub does not declare, or a catalog that is not coming. */
  | { readonly kind: 'native' }
  | { readonly kind: 'plugin'; readonly entryPath: string }

export interface NativeAppLinkContext {
  /** Only a `disconnected` hub will never answer the catalog. */
  readonly connected: boolean
  /** The bounded wait for the catalog is over. */
  readonly waitedOut: boolean
}

/** The entry path of the bundle for the link's `target` (a calendar sub-page has no bundle counterpart: the root). */
export function nativeLinkEntryPath(target: string | null): string {
  return pluginEntryPath(target === null || target === '' ? {} : { [NATIVE_TARGET_PARAM]: target })
}

export function nativeAppLinkDecision(catalog: AppCatalog, appId: string, target: string | null, context: NativeAppLinkContext): NativeAppLinkDecision {
  if (catalog.status === 'pending') return context.connected && !context.waitedOut ? { kind: 'wait' } : { kind: 'native' }
  if (catalog.status === 'unknown') return { kind: 'native' }
  const info = catalog.apps.find((candidate) => candidate.app.id === appId)
  if (info === undefined || info.app.entry.kind !== 'rn-plugin') return { kind: 'native' }
  return { kind: 'plugin', entryPath: nativeLinkEntryPath(target) }
}
