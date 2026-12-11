/**
 * HistoryThumb — the picture on one History row, for ANY signed-in viewer.
 *
 * Reads the artifact record over the viewer-authenticated bridge
 * (`nc.getArtifact`) and draws it the way the Library does: the record's
 * `downloadPath` against the hub, with the session Bearer header. The
 * admin-only `resolveArtifactUrl` of {@link RuleHistoryThumb} is not used here.
 * A missing record, an unreachable hub or an image that fails to load all read
 * "No image right now" — never a broken-image glyph.
 */
import React, { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Image } from 'expo-image'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING } from '../../theme/tokens.js'
import { useArtifactMedia, useNcArtifact } from '../../data/use-nc-artifacts.js'

const THUMB_W = 96
const THUMB_H = 54

/** The History row's leading frame: one size for the image and the icon fallback. */
export function useThumbFrame() {
  const { colors } = useTheme()
  return {
    width: THUMB_W,
    height: THUMB_H,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.surfaceHover,
    overflow: 'hidden' as const,
  }
}

export interface HistoryThumbProps {
  readonly artifactId: string
  /** Drawn, centred, in the frame when there is no image to show. Absent: the "No image right now" text. */
  readonly fallback?: React.ReactNode
}

export function HistoryThumb({ artifactId, fallback }: HistoryThumbProps) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const query = useNcArtifact(artifactId)
  const media = useArtifactMedia()
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null)
  const frame = useThumbFrame()
  if (query.data === undefined && !query.isError) {
    return <View testID={`history-thumb-pending-${artifactId}`} style={frame} />
  }
  const thumb = query.data != null ? media.thumbFor(query.data) : null
  if (thumb === null || thumb.kind === 'placeholder' || thumb.url === brokenUrl) {
    if (fallback !== undefined) {
      return <View style={[frame, styles.center]}>{fallback}</View>
    }
    return (
      <View style={[frame, styles.center]}>
        <Text style={{ color: colors.foregroundSubtle, fontSize: 10, textAlign: 'center', paddingHorizontal: SPACING.xs }}>
          {t('v2.nc.rules.history.noImage')}
        </Text>
      </View>
    )
  }
  return (
    <View style={frame}>
      <Image
        testID={`history-thumb-${artifactId}`}
        source={{ uri: thumb.url, ...(media.headers !== undefined ? { headers: media.headers } : {}) }}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        onError={() => setBrokenUrl(thumb.url)}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
})
