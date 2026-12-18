/** Settings → Advanced → Watch diagnostics (debug mode, iOS): the phone half of the watch probe (planning#1242).
 *  Hands the watch the hub base and the camera the live-plane long-poll watches (never a phone token), schedules the
 *  mirrored test notification, and logs what the watch measured under the scope `watch:probe`. A test tool, not a
 *  product surface. Pairing is not here: it is automatic, and Settings → Account → Apple Watch redoes it. */
import React, { useCallback, useEffect, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useConnection } from '../connection/ConnectionProvider.js'
import { useAllCameras } from '../data/use-cameras.js'
import { log } from '../lib/logger.js'
import { Button } from '../components/ui/Button.js'
import { Row } from '../components/ui/Row.js'
import { Section } from '../components/ui/Section.js'
import { SheetHeader } from '../components/ui/SheetHeader.js'
import { SheetModal } from '../components/ui/SheetModal.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import {
  applyWatchState,
  buildProbeConfig,
  formatProbeResult,
  parseProbeResult,
  scrubProbeText,
  WATCH_PROBE_SCOPE,
} from './watch-probe-model.js'
import type { WatchProbeConfig, WatchProbeResult, WatchProbeState } from 'dominevo-push-kit'

/** Seconds between pressing the notification button and the notification, so the phone can be locked first. */
const NOTIFICATION_DELAY_S = 15

type Kit = typeof import('dominevo-push-kit')

export function WatchProbeSheet({ open, onClose }: { readonly open: boolean; readonly onClose: () => void }) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const { controller } = useConnection()
  const cameras = useAllCameras()
  const camera = (cameras.data ?? []).find((candidate) => candidate.online && !candidate.disabled) ?? null
  const [state, setState] = useState<WatchProbeState | null>(null)
  const [results, setResults] = useState<readonly WatchProbeResult[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return undefined
    let unsubscribe: (() => void) | undefined
    let cancelled = false
    void import('dominevo-push-kit').then(async (kit: Kit) => {
      if (cancelled) return
      // Subscribe BEFORE activating: activation completes asynchronously and its watch-state event may arrive
      // before activateWatchProbe resolves. Events seen before the first state are replayed onto it.
      const early: unknown[] = []
      let activated = false
      unsubscribe = kit.subscribeWatchProbeResults((body) => {
        // The watch's reachability and install state change after activation answered: the sheet follows them.
        if (!activated) early.push(body)
        setState((previous) => applyWatchState(previous, body))
        const result = parseProbeResult(body)
        if (result === null) return
        log.info(WATCH_PROBE_SCOPE, formatProbeResult(result))
        setResults((previous) => [...previous.filter((entry) => entry.id !== result.id), result])
      })
      const initial = await kit.activateWatchProbe()
      activated = true
      if (cancelled) return
      setState(early.reduce<WatchProbeState | null>((state, body) => applyWatchState(state, body), initial))
    })
    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [open])

  /** The probe config: the connected hub and the camera. No credential in it. */
  const probeConfig = useCallback((): WatchProbeConfig | null => {
    const system = controller.getSystem()
    if (system === null || system === undefined || camera === null) return null
    return buildProbeConfig(system.serverUrl, camera.id)
  }, [controller, camera])

  const run = (action: (kit: Kit, config: WatchProbeConfig) => Promise<boolean>, doneKey: string): void => {
    setBusy(true)
    setMessage(null)
    void (async (): Promise<void> => {
      try {
        const config = probeConfig()
        if (config === null) return setMessage(t('v2.settings.watchProbe.noLink'))
        const kit = await import('dominevo-push-kit')
        setMessage(t(await action(kit, config) ? doneKey : 'v2.settings.watchProbe.failed'))
      } catch (error) {
        log.warn(WATCH_PROBE_SCOPE, `phone action failed: ${scrubProbeText(error instanceof Error ? error.message : String(error))}`)
        setMessage(t('v2.settings.watchProbe.failed'))
      } finally {
        setBusy(false)
      }
    })()
  }

  const watchLine = state === null ? '…' : !state.supported ? t('v2.settings.watchProbe.noWatch') : !state.installed ? t('v2.settings.watchProbe.notInstalled') : state.reachable ? t('v2.settings.watchProbe.reachable') : t('v2.settings.watchProbe.notReachable')

  return (
    <SheetModal
      visible={open}
      onClose={onClose}
      testID="watch-probe-sheet"
      sheetStyle={[styles.sheet, { backgroundColor: colors.backgroundElevated, paddingTop: insets.top + SPACING.md, paddingBottom: insets.bottom }]}
    >
      <View style={styles.header}>
        <SheetHeader title={t('v2.settings.watchProbe.title')} onClose={onClose} />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.hint, { color: colors.foregroundMuted }]}>{t('v2.settings.watchProbe.hint')}</Text>
        <Section title={t('v2.settings.watchProbe.setup')}>
          <Row label={t('v2.settings.watchProbe.watch')} value={watchLine} />
          <Row label={t('v2.settings.watchProbe.camera')} value={camera?.name ?? t('v2.settings.watchProbe.noCamera')} last />
        </Section>
        <View style={styles.actions}>
          <Button
            kind="secondary"
            label={t('v2.settings.watchProbe.sendConfig')}
            busy={busy}
            disabled={camera === null}
            onPress={() => run((kit, config) => kit.sendWatchProbeConfig(config), 'v2.settings.watchProbe.configSent')}
          />
          <Button
            label={t('v2.settings.watchProbe.sendNotification')}
            kind="secondary"
            busy={busy}
            disabled={camera === null}
            onPress={() =>
              run(
                (kit, config) =>
                  kit.scheduleWatchProbeNotification(
                    config,
                    t('v2.settings.watchProbe.notificationTitle'),
                    t('v2.settings.watchProbe.notificationBody', { seconds: NOTIFICATION_DELAY_S }),
                    NOTIFICATION_DELAY_S,
                  ),
                'v2.settings.watchProbe.notificationScheduled',
              )
            }
          />
        </View>
        {message === null ? null : <Text style={[styles.hint, { color: colors.foreground }]}>{message}</Text>}
        <Section title={t('v2.settings.watchProbe.results')}>
          {results.length === 0 ? <Row label={t('v2.settings.watchProbe.noResults')} last /> : null}
          {results.map((result, index) => (
            <Row
              key={result.id}
              label={result.title}
              description={formatProbeResult(result)}
              value={result.status}
              last={index === results.length - 1}
            />
          ))}
        </Section>
      </ScrollView>
    </SheetModal>
  )
}

const styles = StyleSheet.create({
  sheet: { height: '100%' },
  header: { paddingHorizontal: SPACING.xl },
  content: { paddingHorizontal: SPACING.xl, paddingBottom: SPACING.xl, gap: SPACING.lg },
  actions: { gap: SPACING.md },
  hint: { fontSize: TYPOGRAPHY.size.sm },
})
