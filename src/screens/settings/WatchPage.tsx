/**
 * Settings → Watch (planning#1342): every Apple Watch setting in one place, iOS only.
 *
 *   • Link     — what the phone can read of the watch: paired, app installed, app open right now, last contact.
 *   • Pairing  — the pairing state and "Pair again" (`WatchPairingSection`).
 *   • Test tool — the probe sheet, debug mode only.
 */
import React, { useState } from 'react'
import { Platform } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { Smartphone, Watch } from '../../lib/icons.js'
import { useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { useWatchLinkState } from '../../watch-probe/use-watch-link-state.js'
import { WatchProbeSheet } from '../../watch-probe/WatchProbeSheet.js'
import { watchStatusRows, type WatchStatusId } from '../../watch-probe/watch-probe-model.js'
import { SettingsGrid } from './SettingsGrid.js'
import { WatchPairingSection } from './WatchPairingSection.js'

const STATUS_LABEL_KEY: Record<WatchStatusId, string> = {
  paired: 'v2.settings.watchLink.paired',
  installed: 'v2.settings.watchLink.installed',
  open: 'v2.settings.watchLink.open',
}

function WatchLinkSection(): React.JSX.Element {
  const { t } = useTranslation()
  const state = useWatchLinkState()
  const rows = watchStatusRows(state)
  const contact = state?.lastContactAt
  const contactText = contact === undefined ? t('v2.settings.watchLink.neverContacted') : new Date(contact).toLocaleString()
  return (
    <Section title={t('v2.settings.watchLink.title')} testID="watch-link-section">
      {state === null ? <Row icon={Watch} label="…" last /> : null}
      {state !== null && rows.length === 0 ? <Row icon={Watch} label={t('v2.settings.watchProbe.noWatch')} last /> : null}
      {rows.map((row) => (
        <Row
          key={row.id}
          label={t(STATUS_LABEL_KEY[row.id])}
          value={t(row.on ? 'v2.settings.watchLink.yes' : 'v2.settings.watchLink.no')}
          testID={`watch-link-${row.id}`}
        />
      ))}
      {rows.length === 0 ? null : <Row label={t('v2.settings.watchLink.lastContact')} value={contactText} testID="watch-link-contact" last />}
    </Section>
  )
}

export function WatchPage(): React.JSX.Element | null {
  const { t } = useTranslation()
  const debugMode = useDeviceSettingsStore((s) => s.settings.debugMode)
  const [probeOpen, setProbeOpen] = useState(false)
  if (Platform.OS !== 'ios') return null
  return (
    <>
      <SettingsGrid>
        <WatchLinkSection />
        <WatchPairingSection />
        {debugMode ? (
          <Section title={t('v2.settings.diagnostics')}>
            <Row icon={Smartphone} label={t('v2.settings.watchProbe.title')} onPress={() => setProbeOpen(true)} last />
          </Section>
        ) : null}
      </SettingsGrid>
      {probeOpen ? <WatchProbeSheet open={probeOpen} onClose={() => setProbeOpen(false)} /> : null}
    </>
  )
}
