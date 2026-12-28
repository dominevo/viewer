/**
 * withdrawn-builds — the app builds this app never opens again (planning#909).
 *
 * The list is compiled in, so it travels with the update of this app, which is signed. A withdrawn build is not followed
 * (`build-choice.ts`), and a copy of it on the phone is not opened, kept as the good one, or stored (`held-builds.ts`).
 * The version is the whole one, build hash included. It is what the hub calls the bytes: until signatures are checked,
 * nothing else binds the two.
 */
export interface WithdrawnBuild {
  readonly addonId: string
  readonly appId: string
  readonly version: string
}

export const WITHDRAWN_BUILDS: readonly WithdrawnBuild[] = []

export const isWithdrawn = ({ addonId, appId, version }: WithdrawnBuild, list: readonly WithdrawnBuild[] = WITHDRAWN_BUILDS): boolean =>
  list.some((build) => build.addonId === addonId && build.appId === appId && build.version === version)

/** The same for a copy on the phone, kept under `<hub>|<addon>|app:<id>` (`plugin-ref.ts`). */
export const isWithdrawnCopy = (family: string, version: string, list: readonly WithdrawnBuild[] = WITHDRAWN_BUILDS): boolean =>
  list.some((build) => build.version === version && family.endsWith(`|${build.addonId}|app:${build.appId}`))
