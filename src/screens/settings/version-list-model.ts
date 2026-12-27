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
import { UNKNOWN_VERSION, splitPluginVersion } from '../../apps/app-versions.js'
import type { PhoneBuild } from '../../plugins/use-phone-builds.js'
import type { BundleState } from './update-state.js'

export type RowState =
  | BundleState
  /** The store has a newer native build than this binary. */
  | { readonly kind: 'storeNewer' }
  /** The hub's build of the app needs a newer version of this app: the copy on the phone stays. */
  | { readonly kind: 'needsAppUpdate' }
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

/** Two builds as a person tells them apart: by version, and with the build when the version is the same. */
function shownBuilds(a: string | null, b: string | null): readonly [string, string] {
  if (a === null) return [UNKNOWN_VERSION, b === null ? UNKNOWN_VERSION : splitPluginVersion(b).version]
  const one = splitPluginVersion(a)
  if (b === null) return [one.version, UNKNOWN_VERSION]
  const two = splitPluginVersion(b)
  if (a === b || one.version !== two.version || one.build === null || two.build === null) return [one.version, two.version]
  return [`${one.version} (${one.build.slice(0, SHORT_BUILD)})`, `${two.version} (${two.build.slice(0, SHORT_BUILD)})`]
}

const SHORT_BUILD = 7

export interface PhoneAppRowInput extends Omit<AppRowInput, 'installed'> {
  /** What the phone holds; `null` until it was read. */
  readonly phone: PhoneBuild | null
  /** The version the hub lists; `null` when nothing says which build it is (the saved list, a file the hub could not read). */
  readonly listed: string | null
  readonly needsAppUpdate: boolean
  /** Said in place of a version when the phone holds no copy. */
  readonly notDownloaded: string
}

function phoneAppState({ phone, listed, needsAppUpdate }: PhoneAppRowInput): RowState {
  if (phone === null) return { kind: 'none' }
  // What waits for a restart can be acted on now, whatever the hub lists meanwhile.
  if (phone.next !== null) return { kind: 'restart' }
  if (phone.phase === 'downloading') return { kind: 'downloading', progress: null }
  // No copy yet: the row says so in place of a version, and nothing is out of date.
  if (phone.running === null && !needsAppUpdate && phone.phase !== 'failed') return { kind: 'none' }
  // The only copy here is one that does not open.
  if (phone.broken === true) return { kind: 'failed', reason: null }
  if (listed === null) return { kind: 'unknown' }
  // Also over a copy that is the newest this app can run: a newer one exists.
  if (needsAppUpdate) return { kind: 'needsAppUpdate' }
  if (phone.listed) return { kind: 'upToDate' }
  if (phone.phase === 'failed') return { kind: 'failed', reason: null }
  return { kind: 'available' }
}

/** An app of the hub on a phone: the copy that runs, the build that waits or that the hub lists, and where it stands. */
export function phoneAppRowModel(input: PhoneAppRowInput): VersionRowModel {
  const { id, label, sub, onOpen, phone, listed, notDownloaded } = input
  const state = phoneAppState(input)
  const newest = phone !== null && phone.next !== null ? phone.nextVersion : listed
  const [installed, available] = phone === null ? [UNKNOWN_VERSION, UNKNOWN_VERSION] : phone.running === null ? [notDownloaded, newest === null ? UNKNOWN_VERSION : splitPluginVersion(newest).version] : shownBuilds(phone.runningVersion, newest)
  return { id, label, sub, onOpen, installed, available, state, actions: state.kind === 'restart' ? ['restart'] : [] }
}
