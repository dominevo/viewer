/**
 * version-list-model — the rows of Settings → About → Versions (planning#1229): component, installed,
 * available, state, and which actions a row offers. Pure; `VersionsList` draws it as columns on a wide
 * screen and as compact rows with a ⋯ menu on a phone.
 *
 * A fact that is not known reads `—` (the screen says "Unknown"), never a guess: expo-updates reports
 * that a newer bundle exists, not which version it is, so "available" is the installed version only when
 * the bundle is current and unknown otherwise.
 */
import type { NativeReleaseState } from '../../app/native-release.js'
import { UNKNOWN_VERSION } from '../../apps/app-versions.js'
import type { BundleState } from './update-state.js'

export type RowState =
  | BundleState
  /** The store has a newer native build than this binary. */
  | { readonly kind: 'storeNewer' }
  /** A fact nothing reports (a hosted app's update state): no state is drawn. */
  | { readonly kind: 'none' }
  | { readonly kind: 'unknown' }

export type RowAction = 'check' | 'redownload' | 'restart'

export interface VersionRowModel {
  readonly id: string
  readonly label: string
  /** The muted second line: what the component is. */
  readonly sub: string
  readonly installed: string
  readonly available: string
  readonly state: RowState
  readonly actions: readonly RowAction[]
  /** Opens the app's own page (a hosted app's row). */
  readonly onOpen?: () => void
}

export function shellState(release: NativeReleaseState): RowState {
  return release === 'newer-available' ? { kind: 'storeNewer' } : release === 'up-to-date' ? { kind: 'upToDate' } : { kind: 'unknown' }
}

/** What the bundle row's actions are: none unless updates run here; "restart" only with a downloaded bundle. */
export function bundleActions(state: BundleState): readonly RowAction[] {
  if (state.kind === 'disabled') return []
  if (state.kind === 'restart') return ['restart', 'check', 'redownload']
  return ['check', 'redownload']
}

/** The version a current bundle is also the newest of; anything else is not known. */
export function bundleAvailable(installed: string, state: BundleState): string {
  return state.kind === 'upToDate' ? installed : UNKNOWN_VERSION
}

/** An action in flight, or a state that already says it: the controls that would only repeat it are off. */
export function actionDisabled(action: RowAction, state: RowState, busy: boolean): boolean {
  if (busy) return true
  if (state.kind === 'checking' || state.kind === 'downloading') return action !== 'restart'
  return false
}

export interface AppRowInput {
  readonly id: string
  readonly label: string
  readonly sub: string
  readonly installed: string
  readonly onOpen: () => void
}

/** A hosted app: its installed version, no available version or state (nothing reports them), no actions. */
export function appRowModel(input: AppRowInput): VersionRowModel {
  return { ...input, available: UNKNOWN_VERSION, state: { kind: 'none' }, actions: [] }
}
