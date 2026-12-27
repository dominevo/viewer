/**
 * AppInfoSheet — "About this app": the ONE sheet that tells which version of an app is running
 * (planning#1220). Opened from the web strip's ⋯ and from the app rows of Settings → About; mounted
 * once in the shell. It reads the catalog, so a hub that stops listing the app closes it.
 */
import React, { useMemo } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Constants from 'expo-constants'
import { useTranslation } from 'react-i18next'

import { useAppCatalog } from '../data/use-apps.js'
import { PickerSheet, PickerSheetButton } from '../components/ui/PickerSheet.js'
import { Row } from '../components/ui/Row.js'
import { Section } from '../components/ui/Section.js'
import { X } from '../lib/icons.js'
import { HOST_API } from '../plugins/host-registry.js'
import { usePhoneBuilds } from '../plugins/use-phone-builds.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { shown } from '../screens/settings/VersionSections.js'
import { findApp, type AppInfo } from './app-catalog.js'
import { useAppInfoStore } from './app-info-store.js'
import { appCompat, appVersionRows, type AppVersionRowId, type LoadedFrom, type RunningCopy } from './app-versions.js'

const NO_APPS: readonly AppInfo[] = []

const ROW_LABEL_KEY: Readonly<Record<AppVersionRowId, string>> = {
  version: 'v2.versions.version',
  build: 'v2.versions.build',
  builtFor: 'v2.versions.builtFor',
  hostApi: 'v2.versions.hostApi',
  addonVersion: 'v2.versions.addonVersion',
  providedBy: 'v2.versions.providedBy',
  loadedFrom: 'v2.versions.loadedFrom',
}

export interface AppInfoSheetViewProps {
  readonly info: AppInfo
  readonly shellVersion: string | null
  readonly loadedFrom: LoadedFrom | null
  /** The copy that runs on this phone, when it is known. */
  readonly running?: RunningCopy | null
  readonly onClose: () => void
}

/** The sheet over one app's facts; `AppInfoSheet` feeds it from the catalog and the stores. */
export function AppInfoSheetView({ info, shellVersion, loadedFrom, running = null, onClose }: AppInfoSheetViewProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const rows = appVersionRows({ info, shellVersion, hostApi: HOST_API, loadedFrom, running })
  const { entry } = info.app
  const name = t(info.app.label.key, { defaultValue: info.app.label.fallback })
  // The app opens with an older build, or no build of it runs here: two different things to say.
  const opens = running !== null || (entry.kind === 'rn-plugin' && entry.needsApp?.followed === false)
  const warning = appCompat(entry, HOST_API) === 'ok' ? null : t(opens ? 'v2.versions.newerNeedsUpdate' : 'v2.apps.pluginUpdateBody', { name })
  return (
    <PickerSheet
      title={name}
      onClose={onClose}
      testID="app-info-sheet"
      headerRight={
        <PickerSheetButton label={t('v2.common.close')} onPress={onClose}>
          <X size={18} color={colors.foreground} />
        </PickerSheetButton>
      }
    >
      <View style={styles.body}>
        {warning === null ? null : (
          <Text testID="app-info-needs-update" style={[styles.warning, { color: colors.warning }]}>
            {warning}
          </Text>
        )}
        <Section>
          {rows.map((row, index) => (
            <Row
              key={row.id}
              testID={`app-info-${row.id}`}
              label={t(ROW_LABEL_KEY[row.id])}
              value={row.id === 'loadedFrom' && (row.value === 'cache' || row.value === 'hub') ? t(row.value === 'cache' ? 'v2.versions.fromCache' : 'v2.versions.fromHub') : shown(row.value, t)}
              last={index === rows.length - 1}
            />
          ))}
        </Section>
      </View>
    </PickerSheet>
  )
}

export function AppInfoSheet(): React.JSX.Element | null {
  const { catalog } = useAppCatalog()
  const appId = useAppInfoStore((s) => s.openAppId)
  const loadedFrom = useAppInfoStore((s) => (appId === null ? null : (s.loadedFrom[appId] ?? null)))
  const close = useAppInfoStore((s) => s.closeAppInfo)
  const info = appId === null ? null : findApp(catalog, appId)
  const shown = useMemo(() => (info === null ? NO_APPS : [info]), [info])
  const builds = usePhoneBuilds(shown)
  if (info === null) return null
  const copy = builds[info.app.id]
  return <AppInfoSheetView info={info} shellVersion={Constants.expoConfig?.version ?? null} loadedFrom={loadedFrom} running={copy === undefined || copy.running === null ? null : { version: copy.runningVersion, listed: copy.listed }} onClose={close} />
}

const styles = StyleSheet.create({
  body: { gap: SPACING.lg, paddingHorizontal: SPACING.xl, paddingBottom: SPACING.xl },
  warning: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
})
