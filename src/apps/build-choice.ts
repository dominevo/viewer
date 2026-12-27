/**
 * build-choice — which of an app's builds this install follows (planning#909).
 *
 * The hub may list two builds of an app: the stable one and a beta. "Beta updates" in the settings decides for the Shell
 * and every app together. Off: the stable build, and the beta leaves the list here, so nothing after this file can show,
 * fetch or name it. On: the NEWER of the two, so a beta that a later stable overtook is not a step back.
 *
 * It only says what to follow. What is open stays open: the copy on the phone is replaced at the next start
 * (`held-builds.ts`), whatever the switch does meanwhile.
 */
import { listedBuildOf } from '../plugins/plugin-ref.js'
import type { UpdateTrack } from '../app/update-track.js'
import { compareVersions } from '../app/native-release.js'
import type { AppCatalog, AppInfo, PluginBuildFiles, RnPluginEntry } from './app-catalog.js'

export interface OfferOptions {
  /** This install follows the beta builds. */
  readonly beta: boolean
  readonly platform: string
}

interface Candidate {
  readonly files: PluginBuildFiles
  readonly track: UpdateTrack
}

const filesOf = ({ native, web, hostApi, version }: PluginBuildFiles): PluginBuildFiles => ({ native, web, hostApi, version })

/** `0.3.0-beta.2+hash` → `['0.3.0', 'beta.2']`. */
function versionParts(raw: string): readonly [string, string | null] {
  const plain = raw.split('+', 1)[0] ?? raw
  const dash = plain.indexOf('-')
  return dash < 0 ? [plain, null] : [plain.slice(0, dash), plain.slice(dash + 1)]
}

/** The stable build came after the beta: a higher version, or the release the beta was made for. */
function overtook(stable: PluginBuildFiles, beta: PluginBuildFiles): boolean {
  const [stableCore, stablePre] = versionParts(stable.version)
  const [betaCore, betaPre] = versionParts(beta.version)
  const order = compareVersions(stableCore, betaCore)
  return order > 0 || (order === 0 && stablePre === null && betaPre !== null)
}

/** The builds this install may follow, best first. */
function candidates({ assets }: AppInfo, entry: RnPluginEntry, { beta: wantsBeta, platform }: OfferOptions): readonly Candidate[] {
  const stable: Candidate | null = entry.betaOnly === true ? null : { files: filesOf(entry), track: 'stable' }
  const beta: Candidate | null = !wantsBeta || entry.beta === undefined ? null : { files: filesOf(entry.beta), track: 'beta' }
  if (stable === null || beta === null) return [beta, stable].filter((c): c is Candidate => c !== null)
  const [a, b] = [listedBuildOf(stable.files, assets, platform), listedBuildOf(beta.files, assets, platform)]
  // Promoted: the same bytes under two names are the stable build.
  if (a.sha256 !== null && a.sha256 === b.sha256) return [stable]
  return overtook(stable.files, beta.files) ? [stable, beta] : [beta, stable]
}

function offer(info: AppInfo, options: OfferOptions): readonly AppInfo[] {
  const { entry } = info.app
  if (entry.kind !== 'rn-plugin') return [info]
  const [first] = candidates(info, entry, options)
  if (first === undefined) return []
  const chosen: RnPluginEntry = {
    kind: 'rn-plugin',
    ...first.files,
    track: first.track,
    home: entry.native,
    ...(entry.acceptsFiles === undefined ? {} : { acceptsFiles: entry.acceptsFiles }),
  }
  return [{ ...info, app: { ...info.app, entry: chosen } }]
}

/** The list with each app as the ONE build this install follows; an app with none is not in it. */
export function offerBuilds(catalog: AppCatalog, options: OfferOptions): AppCatalog {
  if (catalog.status !== 'answered' || !catalog.apps.some(({ app }) => app.entry.kind === 'rn-plugin')) return catalog
  return { ...catalog, apps: catalog.apps.flatMap((info) => offer(info, options)) }
}

/** Whether the switch changes anything in this list: until the settings are read, only such a list has to wait. */
export function waitsForTrack(catalog: AppCatalog): boolean {
  return catalog.status === 'answered' && catalog.apps.some(({ app: { entry } }) => entry.kind === 'rn-plugin' && entry.beta !== undefined)
}
