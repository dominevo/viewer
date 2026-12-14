/**
 * Settings → App: what is set once at install and rarely again.
 *
 *   • General          — theme, language, press feedback.
 *   • About & updates  — version facts, what's new, the OTA check and the
 *                        native build behind it.
 *
 * The four EVENT-haptic rows were deleted on 2026-09-13; the mechanism is
 * still wired and forced off in `HAPTICS_DEFAULTS` — off, not deleted.
 */
import React, { useState } from 'react'
import { Linking, Platform, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import Constants from 'expo-constants'
import { Info, RefreshCcw, Vibrate } from '../../lib/icons.js'
import { nativeReleaseState, storeUrlFor } from '../../app/native-release.js'
import { runningBuildNumber } from '../../app/running-bundle.js'
import { whatsNewHistory, type WhatsNewHistory } from '../../app/whats-new.js'
import { WhatsNewModal } from '../../app/WhatsNewModal.js'
import { useNativeRelease } from '../../data/use-native-release.js'
import { runUpdateCheck } from '../../activity/app-update-activity.js'
import { useTheme } from '../../theme/theme-provider.js'
import type { ThemePreference } from '../../theme/resolve-theme.js'
import { Section } from '../../components/ui/Section.js'
import { Row } from '../../components/ui/Row.js'
import { ToggleRow } from '../../components/ui/ToggleRow.js'
import { SegmentedControl } from '../../components/ui/SegmentedControl.js'
import { useNotice } from '../../components/ui/confirm.js'
import { useLanguage, type LanguagePreference } from '../../data/use-language.js'
import { useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { useServer } from '../../app/ServerProvider.js'
import { planHubUpdates } from '../../app/hub-updates.js'
import { describeTrackedUpdate } from '../../app/update-track.js'
import { useUpdateTrack } from '../../app/update-track-native.js'
import * as Updates from 'expo-updates'
import { useSettings } from '../../data/use-settings.js'
import { SPACING } from '../../theme/tokens.js'
import { useAppCatalog } from '../../data/use-apps.js'
import { useHubVersion } from '../../data/use-hub-version.js'
import { serverLabelOf } from '../../connection/server-name.js'
import { useAppInfoStore } from '../../apps/app-info-store.js'
import { HubVersionRows } from './VersionSections.js'
import { NativeVersionsSection, WebVersionsSection } from './VersionsSection.js'
import { AppIconRow } from './AppIconRow.js'
import { useDesktopShellVersion } from './use-desktop-shell-version.js'
import { NATIVE_BINARY, runningVersionRows, versionValue } from './running-version.js'

export function GeneralSection() {
  const { t } = useTranslation()
  const { colors, preference, setPreference } = useTheme()
  const { preference: langPreference, setPreference: setLangPreference } = useLanguage()
  const { settings, setHaptics } = useSettings()

  const themeOptions: readonly { value: ThemePreference; label: string }[] = [
    { value: 'system', label: t('v2.settings.themeSystem') },
    { value: 'dark', label: t('v2.settings.themeDark') },
    { value: 'light', label: t('v2.settings.themeLight') },
  ]
  // i18n-ok: each language is named in its own language, whatever the UI language
  const languageOptions: readonly { value: LanguagePreference; label: string }[] = [
    { value: 'system', label: t('v2.settings.langSystem') },
    { value: 'it', label: 'Italiano' },
    { value: 'en', label: 'English' },
  ]

  return (
    <Section title={t('v2.settings.general')}>
      <View style={{ padding: SPACING.xl, gap: SPACING.md }}>
        <Text style={{ color: colors.foregroundMuted, fontSize: 13 }}>{t('v2.settings.theme')}</Text>
        <SegmentedControl options={themeOptions} value={preference} onChange={setPreference} />
        <Text style={{ color: colors.foregroundMuted, fontSize: 13, marginTop: SPACING.md }}>
          {t('v2.settings.language')}
        </Text>
        <SegmentedControl options={languageOptions} value={langPreference} onChange={setLangPreference} />
      </View>
      <AppIconRow />
      <ToggleRow
        icon={Vibrate}
        label={t('v2.settings.hapticsUiFeedback')}
        description={t('v2.settings.hapticsUiFeedbackHint')}
        value={settings.haptics.uiFeedback}
        // ToggleRow fires the confirming haptic itself, AFTER the change —
        // so this row demonstrates exactly what it controls.
        onValueChange={(v) => setHaptics('uiFeedback', v)}
        last
      />
    </Section>
  )
}

/** The page's closing note: once, at the very bottom. */
export function SettingsFooterNote() {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <Text
      style={{
        color: colors.foregroundSubtle,
        fontSize: 12,
        textAlign: 'center',
        lineHeight: 17,
        paddingHorizontal: SPACING.lg,
      }}
    >
      {t('v2.settings.footerNote')}
    </Text>
  )
}

export function AboutSection() {
  const { t } = useTranslation()
  const notice = useNotice()
  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const [whatsNew, setWhatsNew] = useState<WhatsNewHistory | null>(null)
  const versionRows = runningVersionRows()
  const desktopVersion = useDesktopShellVersion()
  const { track, automatic } = useUpdateTrack()
  const { server } = useServer()
  const hubVersion = useHubVersion()
  const { catalog } = useAppCatalog()
  const openAppInfo = useAppInfoStore((st) => st.openAppInfo)
  // The track travels only on the hub path: with no usable hub, EAS answers and ignores it.
  const hubOtaActive = planHubUpdates({ serverUrl: server?.serverUrl, track }).kind === 'hub'
  const setTrackOverride = useDeviceSettingsStore((st) => st.setUpdatesTrackOverride)
  // Flipping back to what automatic would pick clears the override.
  const handleBetaToggle = (on: boolean): void => {
    const next = on ? 'beta' : 'stable'
    setTrackOverride(next === automatic ? null : next)
  }

  // The newest native build the hub publishes, against the one we run in.
  const { data: latestNative = null } = useNativeRelease()
  const nativeState = nativeReleaseState(
    { version: Constants.expoConfig?.version, buildNumber: runningBuildNumber() },
    latestNative,
  )
  const nativeRowValue =
    nativeState === 'newer-available' && latestNative
      ? t('v2.updates.nativeNewer', { version: latestNative.version, build: latestNative.buildNumber })
      : nativeState === 'up-to-date'
        ? t('v2.updates.nativeUpToDate')
        : t('v2.updates.nativeUnknown')
  const handleOpenNativeRelease = (): void => {
    if (!latestNative || nativeState !== 'newer-available') return
    const url = storeUrlFor(
      latestNative,
      Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web',
      Constants.expoConfig?.ios?.bundleIdentifier ?? '',
    )
    if (url !== null) void Linking.openURL(url)
  }

  /**
   * Ask the update server RIGHT NOW instead of waiting for the launch check.
   * Only "disabled" and "up to date" need words here; a download, its progress,
   * "restart now" and a failure all show in the Activity (no modal).
   */
  const handleCheckForUpdates = (): void => {
    setCheckingUpdate(true)
    void (async () => {
      try {
        const outcome = await runUpdateCheck(true)
        if (outcome === 'disabled') notice({ title: t('v2.settings.updatesDisabled') })
        else if (outcome === 'up-to-date') notice({ title: t('v2.settings.updateUpToDate') })
      } finally {
        setCheckingUpdate(false)
      }
    })()
  }

  return (
    <>
      <Section title={t('v2.settings.aboutUpdates')}>
        <Row icon={Info} label={t('v2.settings.app')} value="Dominevo" />
        <Row
          label={t('v2.settings.version')}
          value={
            NATIVE_BINARY
              ? `${versionValue(versionRows, 'app')} (${versionValue(versionRows, 'build')})`
              : versionValue(versionRows, 'app')
          }
        />
        {desktopVersion === null ? null : <Row label={t('v2.settings.desktopApp')} value={desktopVersion} />}
        {NATIVE_BINARY ? (
          <>
            <Row label={t('v2.settings.runtimeVersion')} value={versionValue(versionRows, 'runtime')} />
            <Row label={t('v2.settings.runningBundle')} value={versionValue(versionRows, 'update')} />
            {track === null || !hubOtaActive ? null : (
              <>
                <Row
                  label={t('v2.settings.updateTrack')}
                  value={describeTrackedUpdate({
                    track,
                    embedded: Updates.isEmbeddedLaunch,
                    createdAt: Updates.createdAt,
                    embeddedLabel: t('v2.settings.updateEmbedded'),
                  })}
                />
                {/* Device level, applied at once: it picks which updates this install is offered. */}
                {/* save-discard: device-level switch, applies immediately like debug mode */}
                <ToggleRow
                  label={t('v2.settings.betaUpdates')}
                  description={t('v2.settings.betaUpdatesHint')}
                  value={track === 'beta'}
                  onValueChange={handleBetaToggle}
                />
              </>
            )}
          </>
        ) : null}
        {/* The SAME panel the launch announcement opens: the running build
            highlighted, every earlier one listed under it. */}
        <Row
          label={t('v2.updates.whatsNewRow')}
          onPress={() => setWhatsNew(whatsNewHistory(Constants.expoConfig?.version ?? null))}
        />
        <Row
          icon={RefreshCcw}
          label={checkingUpdate ? t('v2.settings.checkingUpdates') : t('v2.settings.checkUpdates')}
          onPress={handleCheckForUpdates}
          last={!NATIVE_BINARY}
        />
        {/* The native build is the one thing an OTA cannot deliver. Meaningless
            off a native binary: there is no binary to be behind, and no store. */}
        {NATIVE_BINARY ? (
          <Row
            label={t('v2.updates.nativeRow')}
            value={nativeRowValue}
            {...(nativeState === 'newer-available' ? { onPress: handleOpenNativeRelease } : {})}
            last
          />
        ) : null}
      </Section>
      <HubVersionRows name={server === null ? null : serverLabelOf(server)} version={hubVersion} />
      {NATIVE_BINARY ? (
        <NativeVersionsSection catalog={catalog} onOpenApp={openAppInfo} />
      ) : (
        <WebVersionsSection catalog={catalog} onOpenApp={openAppInfo} />
      )}
      <WhatsNewModal
        visible={whatsNew !== null}
        latest={whatsNew?.latest ?? null}
        past={whatsNew?.past ?? []}
        onClose={() => {
          setWhatsNew(null)
        }}
      />
    </>
  )
}
