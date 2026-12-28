/** The picture on a camera's device page, and how old it is; a camera that is switched off shows a glyph and asks for none. */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { SnapshotImage } from '../../components/snapshot/SnapshotImage.js'
import { SkeletonBox } from '../../components/ui/SkeletonBox.js'
import type { SnapshotSource } from '../../data/use-snapshot.js'
import { PowerOff } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { sinceText } from '../age.js'

const GLYPH = 40

export interface CameraStillProps {
  readonly deviceId: number
  readonly cameraName: string
  /** `null` = the camera is switched off. */
  readonly source: SnapshotSource | null
  readonly now: number
}

export function CameraStill({ deviceId, cameraName, source, now }: CameraStillProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const missing = source !== null && (source.failed || source.hubUnresponsive)
  return (
    <View style={styles.block}>
      <View style={[styles.box, { backgroundColor: colors.surfaceHover }]} testID="device-page-still" accessible accessibilityRole="image" accessibilityLabel={cameraName}>
        {source === null ? <PowerOff size={GLYPH} color={colors.foregroundMuted} /> : null}
        {source === null || missing || !source.isLoading ? null : <SkeletonBox />}
        {source === null ? null : <SnapshotImage source={source} deviceId={deviceId} style={styles.picture} contentFit="contain" />}
        {missing ? (
          <Text testID="device-page-no-picture" style={[styles.words, { color: colors.foregroundMuted }]}>
            {t('v2.devicePage.camera.noPicture')}
          </Text>
        ) : null}
      </View>
      {source === null || missing || source.capturedAt === null ? null : (
        <Text testID="device-page-picture-age" style={[styles.words, { color: colors.foregroundMuted }]}>
          {t('v2.devicePage.camera.pictureAge', { age: sinceText({ at: source.capturedAt, kind: 'updated' }, now, (key, opts) => t(key, opts)) })}
        </Text>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  block: { gap: SPACING.md },
  box: { width: '100%', aspectRatio: 16 / 9, borderRadius: RADIUS.xl, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  picture: StyleSheet.absoluteFill,
  words: { fontSize: TYPOGRAPHY.size.sm },
})
