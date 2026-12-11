/**
 * What the phone's location permission lets the app do, as ONE state the screens explain.
 *
 * The OS answers differ by platform (iOS `scope` + `accuracy`, Android `accuracy` + a separate background grant);
 * both are normalised into {@link LocationPermissionSnapshot} by `native-location.ts`, and this maps that to a
 * state with an explanation key and what the button does.
 */

export type LocationPermissionState =
  | 'unsupported'
  | 'undetermined'
  | 'refused'
  | 'services-off'
  | 'while-using'
  | 'approximate'
  | 'always'

export interface LocationPermissionSnapshot {
  /** Foreground grant. */
  readonly granted: boolean
  readonly asked: boolean
  /** Whether the OS would still show its prompt. */
  readonly canAskAgain: boolean
  /** The grant covers background use too. */
  readonly background: boolean
  /** The user allowed an approximate location only. */
  readonly approximate: boolean
  /** Location services are switched on for the whole phone. */
  readonly servicesEnabled: boolean
}

export function mapLocationPermission(snapshot: LocationPermissionSnapshot | null): LocationPermissionState {
  if (snapshot === null) return 'unsupported'
  if (!snapshot.granted) return snapshot.asked || !snapshot.canAskAgain ? 'refused' : 'undetermined'
  if (!snapshot.servicesEnabled) return 'services-off'
  if (snapshot.approximate) return 'approximate'
  return snapshot.background ? 'always' : 'while-using'
}

export type PermissionAction = 'request' | 'open-settings' | null

export interface PermissionNotice {
  readonly titleKey: string
  readonly bodyKey: string
  readonly action: PermissionAction
}

/**
 * The explanation of each state that needs one; `always` and `unsupported` have none. `while-using` is the DEFAULT
 * grant, so it is a problem only when the operator turned "Position with the app closed" on (`wantsAlways`).
 */
export function permissionNotice(state: LocationPermissionState, canAskAgain: boolean, wantsAlways = false): PermissionNotice | null {
  switch (state) {
    case 'undetermined':
      return { titleKey: 'v2.personalDevice.perm.undeterminedTitle', bodyKey: 'v2.personalDevice.perm.undeterminedBody', action: 'request' }
    case 'refused':
      return {
        titleKey: 'v2.personalDevice.perm.refusedTitle',
        bodyKey: 'v2.personalDevice.perm.refusedBody',
        action: canAskAgain ? 'request' : 'open-settings',
      }
    case 'services-off':
      return { titleKey: 'v2.personalDevice.perm.servicesOffTitle', bodyKey: 'v2.personalDevice.perm.servicesOffBody', action: 'open-settings' }
    case 'while-using':
      if (!wantsAlways) return null
      return { titleKey: 'v2.personalDevice.perm.whileUsingTitle', bodyKey: 'v2.personalDevice.perm.whileUsingBody', action: 'open-settings' }
    case 'approximate':
      return { titleKey: 'v2.personalDevice.perm.approximateTitle', bodyKey: 'v2.personalDevice.perm.approximateBody', action: 'open-settings' }
    case 'always':
    case 'unsupported':
      return null
  }
}

/** Can a position be read at all (foreground)? */
export function canReadLocation(state: LocationPermissionState): boolean {
  return state === 'always' || state === 'while-using' || state === 'approximate'
}

/** Does the background task get positions while the app is not open? Asked of the snapshot: approximate can be either. */
export function canReadLocationInBackground(snapshot: LocationPermissionSnapshot | null): boolean {
  return snapshot !== null && snapshot.granted && snapshot.servicesEnabled && snapshot.background
}

/** The parts of an expo-location permission answer this file reads. */
export interface PermissionResponseLike {
  readonly status: string
  readonly granted: boolean
  readonly canAskAgain: boolean
  readonly ios?: { readonly scope?: string; readonly accuracy?: string }
  readonly android?: { readonly accuracy?: string }
}

/** The OS's answers (foreground, and the separate background grant where the OS has one) as one snapshot. */
export function snapshotFromResponses(
  foreground: PermissionResponseLike,
  background: PermissionResponseLike | null,
  servicesEnabled: boolean,
): LocationPermissionSnapshot {
  return {
    granted: foreground.granted,
    asked: foreground.status !== 'undetermined',
    canAskAgain: foreground.canAskAgain,
    background: foreground.ios?.scope === 'always' || (background?.granted ?? false),
    approximate: foreground.ios?.accuracy === 'reduced' || foreground.android?.accuracy === 'coarse',
    servicesEnabled,
  }
}
