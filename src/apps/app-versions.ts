/**
 * app-versions — which version of what is running, as pure rules (planning#1220).
 *
 * The shell is one app and every sub app is another: an `rn-plugin` carries its own version
 * (`<semver>+<12-hex build hash>`) and the host API it was built for; any other app is only as
 * new as the addon that ships it. A fact the hub did not send (an older hub) or not read yet reads
 * `—`, which the screens render as "unknown": never a blank, never a hidden row (D315). Nothing here names an app.
 */
import type { AppInfo, ShellAppEntry } from './app-catalog.js'
import { isHostedEntry } from './app-catalog.js'

/** What a fact not read yet renders as. */
export const UNKNOWN_VERSION = '—'

export interface PluginVersion {
  /** The part before `+`: what the operator reads as the version. */
  readonly version: string
  /** The part after `+` (the build hash), `null` when the version carries none. */
  readonly build: string | null
}

/** `0.1.51+abc123def456` → version `0.1.51`, build `abc123def456`. No `+` (or an empty tail) → no build. */
export function splitPluginVersion(raw: string): PluginVersion {
  const at = raw.indexOf('+')
  if (at < 0) return { version: raw, build: null }
  const build = raw.slice(at + 1)
  return { version: raw.slice(0, at), build: build === '' ? null : build }
}

export type AppCompat = 'ok' | 'needs-app-update'

/**
 * Is there a build of the app that this one cannot run? Only a plugin declares a host API; one built for a NEWER API than
 * this app implements, or for host modules it lacks, needs an app update. What opens meanwhile is `build-choice.ts`'s.
 */
export function appCompat(entry: ShellAppEntry, hostApi: number): AppCompat {
  return entry.kind === 'rn-plugin' && (entry.needsApp !== undefined || entry.hostApi > hostApi) ? 'needs-app-update' : 'ok'
}

/** Where a plugin bundle was read from: the device cache or the hub (`PluginLoad.from`, `network` = hub). */
export type LoadedFrom = 'cache' | 'hub'

export type AppVersionRowId = 'version' | 'build' | 'builtFor' | 'hostApi' | 'addonVersion' | 'providedBy' | 'loadedFrom'

export interface AppVersionRow {
  readonly id: AppVersionRowId
  /** Never empty. For `loadedFrom` it is `cache` or `hub` (the screen names them) or `—` before the load. */
  readonly value: string
}

export interface RunningCopy {
  /** `null`: nothing says it. */
  readonly version: string | null
  readonly listed: boolean
}

export interface AppVersionInput {
  readonly info: AppInfo
  /** The shell's own version (`expoConfig.version`), shown for the app the shell hosts. */
  readonly shellVersion: string | null
  /** The contract version this build implements (`HOST_API`). */
  readonly hostApi: number
  /** Where the plugin bundle came from; `null` before it loaded. */
  readonly loadedFrom: LoadedFrom | null
  /** On a phone, the copy that runs, and whether it is the build the hub lists; absent or `null` where that is not known. */
  readonly running?: RunningCopy | null
}

/**
 * The rows of the "About this app" sheet, in display order. Which facts EXIST is decided here:
 * plugin → version, build, built-for, host API, (addon version), provided-by, loaded-from;
 * the hosted Viewer → the shell version and provided-by; any other app → the addon version when the
 * hub sent one, and provided-by.
 */
export function appVersionRows({ info, shellVersion, hostApi, loadedFrom, running = null }: AppVersionInput): readonly AppVersionRow[] {
  const entry = info.app.entry
  const providedBy: AppVersionRow = { id: 'providedBy', value: info.addonId }
  // An older hub omits the addon's version: the row stays and says so (not-yet-known is not absent, D315).
  const addonVersion: readonly AppVersionRow[] = [{ id: 'addonVersion', value: info.addonVersion ?? UNKNOWN_VERSION }]
  if (entry.kind === 'rn-plugin') {
    const split = splitPluginVersion(running === null ? entry.version : (running.version ?? ''))
    // The hub says what the build it LISTS was made for, nothing about an older copy.
    const builtFor = running === null || running.listed ? String(entry.hostApi) : UNKNOWN_VERSION
    return [
      { id: 'version', value: split.version === '' ? UNKNOWN_VERSION : split.version },
      { id: 'build', value: split.build ?? UNKNOWN_VERSION },
      { id: 'builtFor', value: builtFor },
      { id: 'hostApi', value: String(hostApi) },
      ...addonVersion,
      providedBy,
      { id: 'loadedFrom', value: loadedFrom ?? UNKNOWN_VERSION },
    ]
  }
  if (isHostedEntry(entry)) return [{ id: 'version', value: shellVersion ?? UNKNOWN_VERSION }, providedBy]
  return [{ id: 'version', value: info.addonVersion ?? UNKNOWN_VERSION }, providedBy]
}

/** The short value an app's row in Settings → About shows. */
export function appShortVersion({ info, shellVersion }: Pick<AppVersionInput, 'info' | 'shellVersion'>): string {
  const entry = info.app.entry
  if (entry.kind === 'rn-plugin') return splitPluginVersion(entry.version).version
  if (isHostedEntry(entry)) return shellVersion ?? UNKNOWN_VERSION
  return info.addonVersion ?? UNKNOWN_VERSION
}

/** The hub's version out of a `system.getVersion` answer; `null` when an older hub omits it. */
export function hubVersionOf(raw: unknown): string | null {
  if (typeof raw !== 'object' || raw === null || !('serverVersion' in raw)) return null
  const v = raw.serverVersion
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null
}
