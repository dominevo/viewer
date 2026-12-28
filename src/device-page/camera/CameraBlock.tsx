/**
 * What the page of a camera has in place of the headline, the day's chart and the values of the other kinds (planning#1422):
 * its last picture, its state, the way to its screen, and its values.
 *
 * It mounts no player: live, the timeline and talking are on the camera's own screen, one press away. It takes nothing from
 * `components/camera`, so it stays with the shell when Cameras is an app of its own (planning#909).
 */
import React, { useEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { HeroModel } from '@dominevo/types'

import { CatalogIcon } from '../../components/CatalogIcon.js'
import { Button } from '../../components/ui/Button.js'
import { switchedOffIds } from '../../data/camera-switches.js'
import { useDeviceIdentity } from '../../data/device-detail-status.js'
import { useCameraSwitches } from '../../data/use-camera-switches.js'
import type { HeroLocale } from '../../hero/hero-view.js'
import { Download, PowerOff, RefreshCw, Video } from '../../lib/icons.js'
import { openCameraFromDevicePage } from '../../navigation/open-camera.js'
import { useTheme } from '../../theme/theme-provider.js'
import { ICON, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { HEADLINE_GLYPH, PageHeadline } from '../PageHeadline.js'
import type { PageView } from '../page-model.js'
import { ValuesCard } from '../ValuesCard.js'
import { CameraStill } from './CameraStill.js'
import { cameraView, RINGING_MS } from './camera-view.js'
import { useCameraStill } from './use-camera-still.js'

/** From this width the picture and what is said of it stand side by side: a full-width picture would fill the page. */
const SIDE_BY_SIDE_MIN = 700

export interface CameraBlockProps {
  readonly deviceId: number
  readonly name: string
  readonly model: HeroModel
  readonly view: PageView
  readonly locale: HeroLocale
  readonly now: number
  readonly admin: boolean
  readonly active: boolean
  /** What stands between the state and the values. */
  readonly children?: React.ReactNode
}

/** No event says that a doorbell has stopped ringing: the hub is asked again when it must have. */
function useAskAfterRinging(deviceId: number, ringing: boolean): void {
  const queryClient = useQueryClient()
  useEffect(() => {
    if (!ringing) return undefined
    const over = setTimeout(() => void queryClient.invalidateQueries({ queryKey: ['v2', 'hero', 'model', String(deviceId)] }), RINGING_MS)
    return () => clearTimeout(over)
  }, [deviceId, queryClient, ringing])
}

export function CameraBlock({ deviceId, name, model, view, locale, now, admin, active, children }: CameraBlockProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const identity = useDeviceIdentity(deviceId, active)
  const disabled = identity.data?.disabled === true
  const switches = useCameraSwitches(deviceId, active && !disabled).data
  // No picture is asked for while the hub is still saying whether the camera is in service.
  const still = useCameraStill({ deviceId, cameraName: name, shown: active && !disabled && !identity.isLoading })
  const { source } = still
  const camera = cameraView(
    model,
    view,
    { disabled, asleep: source.sleeping, functionsOff: switches === undefined ? null : switchedOffIds(switches.switches).length, admin, now },
    locale,
    (key, opts) => t(key, opts),
  )
  useAskAfterRinging(deviceId, active && camera.state === 'ringing')
  const [wide, setWide] = useState(false)
  const off = camera.state === 'off'

  return (
    <>
      <View style={wide ? styles.beside : styles.stacked} onLayout={(event) => setWide(event.nativeEvent.layout.width >= SIDE_BY_SIDE_MIN)} testID="device-page-camera">
        <View style={wide ? styles.pictureSide : null}>
          <CameraStill deviceId={deviceId} cameraName={name} source={off ? null : source} now={now} />
        </View>
        <View style={wide ? styles.wordsSide : styles.stacked}>
          <PageHeadline
            icon={(ink) => (off ? <PowerOff size={HEADLINE_GLYPH} color={ink} /> : <CatalogIcon iconKey={view.icon} size={HEADLINE_GLYPH} color={ink} />)}
            tone={camera.tone}
            lit={camera.lit}
            offline={view.offline && !off}
            title={camera.title}
            subtitle={camera.subtitle}
            problem={off ? null : view.problem}
          />
          <View style={styles.buttons}>
            <Button size="xl" icon={(ink) => <Video size={ICON.lg} color={ink} />} label={t('v2.devicePage.camera.open')} onPress={() => openCameraFromDevicePage(deviceId)} testID="device-page-open-camera" />
            {off ? null : (
              <View style={styles.line}>
                <Button grow size="xl" kind="neutral" icon={(ink) => <RefreshCw size={ICON.lg} color={ink} />} label={t('v2.devicePage.camera.refresh')} disabled={!camera.mayRefresh} busy={still.refreshing} onPress={still.refresh} testID="device-page-refresh-picture" />
                <Button grow size="xl" kind="neutral" icon={(ink) => <Download size={ICON.lg} color={ink} />} label={t('v2.devicePage.camera.save')} disabled={source.uri === null || source.failed} busy={still.saving} onPress={still.save} testID="device-page-save-picture" />
              </View>
            )}
            {still.refreshFailed && !off ? (
              <Text accessibilityRole="alert" testID="device-page-refresh-failed" style={[styles.words, { color: colors.danger }]}>
                {t('v2.devicePage.camera.refreshFailed')}
              </Text>
            ) : null}
            {camera.hint === null ? null : (
              <Text testID="device-page-camera-hint" style={[styles.words, { color: colors.foregroundMuted }]}>
                {camera.hint}
              </Text>
            )}
          </View>
          {camera.functionsOff === null ? null : (
            <Text testID="device-page-functions-off" style={[styles.words, styles.strong, { color: colors.warning }]}>
              {camera.functionsOff}
            </Text>
          )}
        </View>
      </View>
      {children}
      <ValuesCard values={camera.values} now={now} />
    </>
  )
}

const styles = StyleSheet.create({
  stacked: { gap: SPACING.xl },
  beside: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.xl },
  pictureSide: { flex: 6 },
  wordsSide: { flex: 5, gap: SPACING.xl },
  buttons: { gap: SPACING.md },
  line: { flexDirection: 'row', gap: SPACING.md },
  words: { fontSize: TYPOGRAPHY.size.sm },
  strong: { fontWeight: TYPOGRAPHY.weight.medium },
})
