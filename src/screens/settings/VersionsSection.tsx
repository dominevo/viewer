/**
 * The Versions section of Settings → About, wired (planning#1229): the installed app (the binary),
 * the Shell (the JS that runs, updated over the air) and every app, from the apps catalog, the copies
 * on this phone, the native release file and expo-updates (planning#909). The Shell row
 * lives only on a native binary; on the web and in the desktop shell there is no viewer-OTA channel to
 * ask, so the app row is read-only (installed version, no actions).
 */
import React from 'react'
import { Platform } from 'react-native'
import { useTranslation } from 'react-i18next'
import Constants from 'expo-constants'

import type { AppCatalog, AppInfo } from '../../apps/app-catalog.js'
import { hubAnswer, isHostedEntry, orderApps } from '../../apps/app-catalog.js'
import { UNKNOWN_VERSION, appCompat, appShortVersion } from '../../apps/app-versions.js'
import { planHubUpdates } from '../../app/hub-updates.js'
import { installedAppBuild, installedAppVersion } from '../../app/native-app-version.js'
import { nativeReleaseState } from '../../app/native-release.js'
import { runningBuildNumber } from '../../app/running-bundle.js'
import { useServer } from '../../app/ServerProvider.js'
import { useUpdateTrack } from '../../app/update-track-native.js'
import { useNativeRelease } from '../../data/use-native-release.js'
import { HOST_API } from '../../plugins/host-registry.js'
import { listedBuildOf } from '../../plugins/plugin-ref.js'
import { usePhoneBuilds } from '../../plugins/use-phone-builds.js'
import { runningVersionRows, versionValue } from './running-version.js'
import { useBundleControl, VersionsList } from './VersionsList.js'
import { appRowModel, phoneAppRowModel, shellState, type RowAction, type VersionRowModel } from './version-list-model.js'

interface VersionsSectionProps {
  readonly catalog: AppCatalog
  readonly onOpenApp: (appId: string) => void
}

const BUNDLE_ID = 'viewer-bundle'

/** `sameBuild`: the version of this build; the hosted viewer app at that version is the build itself and is not listed twice. */
function useAppRows(catalog: AppCatalog, onOpenApp: (appId: string) => void, sameBuild: string): readonly VersionRowModel[] {
  const { t } = useTranslation()
  if (catalog.status !== 'answered') return []
  const shellVersion = Constants.expoConfig?.version ?? null
  const listed = orderApps(catalog.apps).filter((info) => !isHostedEntry(info.app.entry) || appShortVersion({ info, shellVersion }) !== sameBuild)
  return listed.map((info) =>
    appRowModel({
      id: info.app.id,
      label: t(info.app.label.key, { defaultValue: info.app.label.fallback }),
      sub: t(isHostedEntry(info.app.entry) ? 'v2.versions.sub.hostedViewer' : 'v2.versions.sub.hostedApp'),
      installed: appShortVersion({ info, shellVersion }),
      onOpen: () => onOpenApp(info.app.id),
    }),
  )
}

const NO_APPS: readonly AppInfo[] = []

/** The apps on a phone: the copy each one runs from, not the build the hub lists. */
function usePhoneAppRows(catalog: AppCatalog, onOpenApp: (appId: string) => void): readonly VersionRowModel[] {
  const { t } = useTranslation()
  const apps = catalog.status === 'answered' ? catalog.apps : NO_APPS
  const builds = usePhoneBuilds(apps)
  const hubSaid = hubAnswer(catalog).status === 'answered'
  return orderApps(apps).map((info) => {
    const { app } = info
    const row = { id: app.id, label: t(app.label.key, { defaultValue: app.label.fallback }), sub: t('v2.versions.sub.hostedApp'), onOpen: () => onOpenApp(app.id) }
    if (app.entry.kind === 'rn-plugin') {
      const phone = builds[app.id] ?? null
      return phoneAppRowModel({
        ...row,
        ...(phone === null ? {} : { sub: t(phone.track === 'beta' ? 'v2.versions.sub.hostedAppBeta' : 'v2.versions.sub.hostedAppStable') }),
        phone,
        listed: hubSaid && app.entry.withdrawn !== true && listedBuildOf(app.entry, info.assets, Platform.OS).identified ? (app.entry.needsApp?.version ?? app.entry.version) : null,
        needsAppUpdate: appCompat(app.entry, HOST_API) === 'needs-app-update',
        notDownloaded: t('v2.versions.notDownloaded'),
      })
    }
    // The Cameras app is part of the Shell until it is an app of its own: it has no version to compare.
    if (isHostedEntry(app.entry)) return appRowModel({ ...row, sub: t('v2.versions.sub.viewer'), installed: t('v2.versions.included') })
    return appRowModel({ ...row, installed: appShortVersion({ info, shellVersion: null }) })
  })
}

/** The track of the Shell's updates, where the hub delivers them (elsewhere there is no track to name). */
function useShellSub(): string {
  const { t } = useTranslation()
  const { server } = useServer()
  const { track } = useUpdateTrack()
  if (track === null || planHubUpdates({ serverUrl: server?.serverUrl, track }).kind !== 'hub') return t('v2.versions.sub.bundle')
  return t(track === 'beta' ? 'v2.versions.sub.bundleBeta' : 'v2.versions.sub.bundleStable')
}

/** A native binary: the installed app, the Shell (with actions) and the apps. */
export function NativeVersionsSection({ catalog, onOpenApp }: VersionsSectionProps): React.JSX.Element {
  const { t } = useTranslation()
  const rows = runningVersionRows()
  const shell = versionValue(rows, 'app')
  // The binary's own version: the JS version moves with every update over the air and says nothing about it.
  const binary = installedAppVersion()
  const installed = `${binary ?? t('v2.versions.unknown')} (${installedAppBuild() ?? versionValue(rows, 'build')})`
  const shellSub = useShellSub()
  const { data: latestNative = null } = useNativeRelease()
  const release = nativeReleaseState({ version: binary ?? Constants.expoConfig?.version, buildNumber: runningBuildNumber() }, latestNative)
  const bundle = useBundleControl(shell)
  const apps = usePhoneAppRows(catalog, onOpenApp)
  const list: readonly VersionRowModel[] = [
    {
      id: 'app-shell',
      label: t('v2.versions.installedApp'),
      sub: t('v2.versions.sub.shell'),
      installed,
      available: release === 'newer-available' && latestNative !== null ? `${latestNative.version} (${latestNative.buildNumber})` : release === 'up-to-date' ? installed : UNKNOWN_VERSION,
      state: shellState(release),
      actions: [],
    },
    {
      id: BUNDLE_ID,
      label: t('v2.versions.bundle'),
      sub: shellSub,
      installed: shell,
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
