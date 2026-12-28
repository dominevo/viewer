/**
 * build-choice — which of an app's builds this install follows (planning#909).
 *
 * The hub may list two builds of an app: the stable one and a beta. "Beta updates" in the settings decides for the Shell
 * and every app together. Off: the stable build, and the beta leaves the list here, so nothing after this file can show,
 * fetch or name it. On: the NEWER of the two, so a beta that a later stable overtook is not a step back.
 *
 * A build may need a newer version of this app: a higher host API, or a host module the installed binary lacks. Then the
 * other build is followed if this app can run it (never the beta with the switch off), and else the copy on the phone
 * stays. Either way the entry says so in `needsApp`; only when nothing at all opens does the person get a refusal.
 *
 * A withdrawn build (`withdrawn-builds.ts`) is passed over as if the hub did not list it. When no other is left the app
 * stays in the list and says so: the phone may hold an older copy that is good, and else the person gets the refusal.
 *
 * It only says what to follow. What is open stays open: the copy on the phone is replaced at the next start
 * (`held-builds.ts`), whatever the switch does meanwhile.
 */
import { listedBuildOf } from '../plugins/plugin-ref.js'
import type { UpdateTrack } from '../app/update-track.js'
import { isWithdrawn, type WithdrawnBuild } from '../plugins/withdrawn-builds.js'
import { compareBuildVersions } from '../plugins/build-version.js'
import type { AppCatalog, AppInfo, PluginBuildFiles, RnPluginEntry, UnfitBuild } from './app-catalog.js'

export interface OfferOptions {
  /** This install follows the beta builds. */
  readonly beta: boolean
  readonly platform: string
  /** The host API of this app. */
  readonly hostApi: number
  /** Which of these host modules this app cannot give. */
  readonly missingModules: (names: readonly string[]) => readonly string[]
  /** The list compiled into this app, unless a test brings another. */
  readonly withdrawn?: (build: WithdrawnBuild) => boolean
}

interface Candidate {
  readonly files: PluginBuildFiles
  readonly track: UpdateTrack
}

const filesOf = ({ native, web, hostApi, version, nativeModules, signature }: PluginBuildFiles): PluginBuildFiles => ({ native, web, hostApi, version, ...(nativeModules === undefined ? {} : { nativeModules }), ...(signature === undefined ? {} : { signature }) })

/** What keeps this app from running a build; `null` when nothing does. */
function unfit({ version, hostApi, nativeModules = [] }: PluginBuildFiles, options: OfferOptions): Omit<UnfitBuild, 'followed'> | null {
  const missing = options.missingModules(nativeModules)
  return hostApi > options.hostApi || missing.length > 0 ? { version, hostApi, missing } : null
}

/** The builds this install may follow, best first. */
function candidates({ assets }: AppInfo, entry: RnPluginEntry, { beta: wantsBeta, platform }: OfferOptions): readonly Candidate[] {
  const stable: Candidate | null = entry.betaOnly === true ? null : { files: filesOf(entry), track: 'stable' }
  const beta: Candidate | null = !wantsBeta || entry.beta === undefined ? null : { files: filesOf(entry.beta), track: 'beta' }
  if (stable === null || beta === null) return [beta, stable].filter((c): c is Candidate => c !== null)
  const [a, b] = [listedBuildOf(stable.files, assets, platform), listedBuildOf(beta.files, assets, platform)]
  // Promoted: the same bytes under two names are the stable build.
  if (a.sha256 !== null && a.sha256 === b.sha256) return [stable]
  // The stable build came after the beta: a higher version, or the release the beta was made for.
  return compareBuildVersions(stable.files.version, beta.files.version) > 0 ? [stable, beta] : [beta, stable]
}

function offer(info: AppInfo, options: OfferOptions): readonly AppInfo[] {
  const { entry } = info.app
  if (entry.kind !== 'rn-plugin') return [info]
  const isGone = options.withdrawn ?? isWithdrawn
  const listed = candidates(info, entry, options)
  const usable = listed.filter(({ files: { version } }) => !isGone({ addonId: info.addonId, appId: info.app.id, version }))
  const withdrawn = usable.length === 0
  const ranked = withdrawn ? listed.slice(0, 1) : usable
  const best = ranked[0]
  if (best === undefined) return []
  const chosen = ranked.find(({ files }) => unfit(files, options) === null) ?? best
  // The best one, not every one passed over: what the person is told is that something newer is there.
  const needsApp = unfit(best.files, options)
  const other = ranked.find((c) => c !== chosen && unfit(c.files, options) === null)
  const followed: RnPluginEntry = {
    kind: 'rn-plugin',
    ...chosen.files,
    track: chosen.track,
    home: entry.native,
    ...(withdrawn ? { withdrawn: true } : {}),
    ...(other === undefined ? {} : { fallback: { ...other.files, track: other.track } }),
    ...(needsApp === null ? {} : { needsApp: { ...needsApp, followed: chosen === best } }),
    ...(entry.acceptsFiles === undefined ? {} : { acceptsFiles: entry.acceptsFiles }),
  }
  return [{ ...info, app: { ...info.app, entry: followed } }]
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
