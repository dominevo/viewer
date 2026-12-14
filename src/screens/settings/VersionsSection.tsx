/**
 * The Versions section of Settings → About, wired (planning#1229): the app, the viewer bundle and
 * every hosted app, from the apps catalog, the native release file and expo-updates. The bundle row
 * lives only on a native binary; on the web and in the desktop shell there is no viewer-OTA channel to
 * ask, so the app row is read-only (installed version, no actions).
 */
import React from 'react'
import { useTranslation } from 'react-i18next'
import Constants from 'expo-constants'

import type { AppCatalog } from '../../apps/app-catalog.js'
import { isHostedEntry, orderApps } from '../../apps/app-catalog.js'
import { UNKNOWN_VERSION, appShortVersion } from '../../apps/app-versions.js'
import { nativeReleaseState } from '../../app/native-release.js'
import { runningBuildNumber } from '../../app/running-bundle.js'
import { useNativeRelease } from '../../data/use-native-release.js'
import { runningVersionRows, versionValue } from './running-version.js'
import { useBundleControl, VersionsList } from './VersionsList.js'
import { appRowModel, shellState, type RowAction, type VersionRowModel } from './version-list-model.js'

interface VersionsSectionProps {
  readonly catalog: AppCatalog
  readonly onOpenApp: (appId: string) => void
}

const BUNDLE_ID = 'viewer-bundle'

/** `sameBuild`: the version of this build; the hosted viewer app at that version is the build itself and is not listed twice. */
function useAppRows(catalog: AppCatalog, onOpenApp: (appId: string) => void, sameBuild: string | null = null): readonly VersionRowModel[] {
  const { t } = useTranslation()
  if (catalog.status !== 'answered') return []
  const shellVersion = Constants.expoConfig?.version ?? null
  const listed = orderApps(catalog.apps).filter((info) => sameBuild === null || !isHostedEntry(info.app.entry) || appShortVersion({ info, shellVersion }) !== sameBuild)
  return listed.map((info) =>
    appRowModel({
      id: info.app.id,
      label: t(info.app.label.key, { defaultValue: info.app.label.fallback }),
      sub: t(sameBuild !== null && isHostedEntry(info.app.entry) ? 'v2.versions.sub.hostedViewer' : 'v2.versions.sub.hostedApp'),
      installed: appShortVersion({ info, shellVersion }),
      onOpen: () => onOpenApp(info.app.id),
    }),
  )
}

/** A native binary: the shell, the bundle (with actions) and the apps. */
export function NativeVersionsSection({ catalog, onOpenApp }: VersionsSectionProps): React.JSX.Element {
  const { t } = useTranslation()
  const rows = runningVersionRows()
  const app = versionValue(rows, 'app')
  const build = versionValue(rows, 'build')
  const { data: latestNative = null } = useNativeRelease()
  const release = nativeReleaseState({ version: Constants.expoConfig?.version, buildNumber: runningBuildNumber() }, latestNative)
  const bundle = useBundleControl(app)
  const apps = useAppRows(catalog, onOpenApp)
  const list: readonly VersionRowModel[] = [
    {
      id: 'app-shell',
      label: t('v2.versions.shell'),
      sub: t('v2.versions.sub.shell'),
      installed: `${app} (${build})`,
      available: release === 'newer-available' && latestNative !== null ? `${latestNative.version} (${latestNative.buildNumber})` : release === 'up-to-date' ? `${app} (${build})` : UNKNOWN_VERSION,
      state: shellState(release),
      actions: [],
    },
    {
      id: BUNDLE_ID,
      label: t('v2.versions.bundle'),
      sub: t('v2.versions.sub.bundle'),
      installed: app,
      available: bundle.available,
      state: bundle.state,
      actions: bundle.actions,
    },
    ...apps,
  ]
  return <VersionsList rows={list} busyRow={bundle.busy ? BUNDLE_ID : null} onAction={(_id: string, action: RowAction) => bundle.run(action)} appsStatus={catalog.status} />
}

/** The web build and the desktop shell: the app row only reads, the apps are listed as on a phone. */
export function WebVersionsSection({ catalog, onOpenApp }: VersionsSectionProps): React.JSX.Element {
  const { t } = useTranslation()
  const app = versionValue(runningVersionRows(), 'app')
  const apps = useAppRows(catalog, onOpenApp, app)
  const list: readonly VersionRowModel[] = [
    { id: 'app-web', label: t('v2.versions.viewer'), sub: t('v2.versions.sub.viewer'), installed: app, available: UNKNOWN_VERSION, state: { kind: 'none' }, actions: [] },
    ...apps,
  ]
  return <VersionsList rows={list} busyRow={null} onAction={() => undefined} appsStatus={catalog.status} />
}
