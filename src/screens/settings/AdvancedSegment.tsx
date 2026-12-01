/**
 * Settings → Advanced: the diagnostic and destructive end of the page.
 *
 *   • Network     — routes, pin, re-probe, diagnosis (`NetworkSection`).
 *   • Diagnostics — debug mode (device-local) and the in-app log viewer.
 *   • Data        — export the settings, clear the cache, reset.
 */
import React, { useState } from 'react'
import { Share } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { Bug, Download, RefreshCw, RotateCcw, ScrollText, Trash2 } from '../../lib/icons.js'
import { Section } from '../../components/ui/Section.js'
import { Row } from '../../components/ui/Row.js'
import { ToggleRow } from '../../components/ui/ToggleRow.js'
import { useConfirm, useNotice } from '../../components/ui/confirm.js'
import { useServer } from '../../app/ServerProvider.js'
import { readUpdateState } from '../../app/hub-updates-native.js'
import { planHubUpdates } from '../../app/hub-updates.js'
import { useSettings } from '../../data/use-settings.js'
import { clearAppCache } from '../../data/clear-cache.js'
import { useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { SettingsGrid } from './SettingsGrid.js'
import { NetworkSection } from './NetworkSection.js'
import { LogsModal } from './LogsModal.js'

const HUB_UPDATE_SOURCE_KEY = {
  hub: 'v2.settings.hubUpdatesSource.hub',
  eas: 'v2.settings.hubUpdatesSource.eas',
  disabled: 'v2.settings.hubUpdatesSource.disabled',
} as const

export interface AdvancedSegmentProps {
  /** The segment is on screen (tab focused, app foreground, segment shown). */
  readonly active: boolean
}

export function AdvancedSegment({ active }: AdvancedSegmentProps) {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const notice = useNotice()
  const queryClient = useQueryClient()
  const { settings, resetSettings } = useSettings()
  // A DEVICE setting — never part of the account settings.
  const debugMode = useDeviceSettingsStore((s) => s.settings.debugMode)
  const setDebugMode = useDeviceSettingsStore((s) => s.setDebugMode)
  const hubUpdates = useDeviceSettingsStore((s) => s.settings.hubUpdates)
  const setHubUpdates = useDeviceSettingsStore((s) => s.setHubUpdates)
  const { server, token } = useServer()
  const [logsOpen, setLogsOpen] = useState(false)
  const updateState = readUpdateState(planHubUpdates({ enabled: hubUpdates, serverUrl: server?.serverUrl, token }))

  const handleClearCache = (): void => {
    void (async (): Promise<void> => {
      const ok = await confirm({
        title: t('v2.settings.clearCacheConfirmTitle'),
        message: t('v2.settings.clearCacheConfirmBody'),
        confirmLabel: t('v2.settings.confirm'),
        cancelLabel: t('v2.settings.cancel'),
        destructive: true,
      })
      if (!ok) return
      await clearAppCache(queryClient)
      notice({ title: t('v2.settings.clearCacheDone') })
    })()
  }

  const handleExportSettings = (): void => {
    const json = JSON.stringify(settings, null, 2)
    void Share.share({ message: json }).catch((e: unknown) => {
      console.error('[settings] export share failed', e)
    })
  }

  const handleResetSettings = (): void => {
    void (async (): Promise<void> => {
      const ok = await confirm({
        title: t('v2.settings.resetConfirmTitle'),
        message: t('v2.settings.resetConfirmBody'),
        confirmLabel: t('v2.settings.confirm'),
        cancelLabel: t('v2.settings.cancel'),
        destructive: true,
      })
      if (!ok) return
      resetSettings()
    })()
  }

  return (
    <>
      <SettingsGrid>
        <NetworkSection active={active} />

        <Section title={t('v2.settings.diagnostics')}>
          <ToggleRow
            icon={Bug}
            label={t('v2.settings.debugMode')}
            description={t('v2.settings.debugModeHint')}
            value={debugMode}
            onValueChange={setDebugMode}
          />
          {/* Hidden: shown only with debug mode on (planning#821). */}
          {debugMode ? (
            <ToggleRow
              icon={RefreshCw}
              label={t('v2.settings.hubUpdates')}
              description={t('v2.settings.hubUpdatesState', {
                source: t(HUB_UPDATE_SOURCE_KEY[updateState.source]),
                launch: t(updateState.embedded ? 'v2.settings.hubUpdatesEmbedded' : 'v2.settings.hubUpdatesDownloaded'),
                id: updateState.updateId ?? '—',
                runtime: updateState.runtime ?? '—',
              })}
              value={hubUpdates}
              onValueChange={setHubUpdates}
            />
          ) : null}
          <Row icon={ScrollText} label={t('v2.settings.viewLogs')} onPress={() => setLogsOpen(true)} last />
        </Section>

        <Section title={t('v2.settings.data')}>
          <Row icon={Download} label={t('v2.settings.exportSettings')} onPress={handleExportSettings} />
          <Row icon={Trash2} label={t('v2.settings.clearCache')} onPress={handleClearCache} />
          <Row
            icon={RotateCcw}
            label={t('v2.settings.resetSettings')}
            danger
            onPress={handleResetSettings}
            last
          />
        </Section>
      </SettingsGrid>
      <LogsModal open={logsOpen} onClose={() => setLogsOpen(false)} />
    </>
  )
}
