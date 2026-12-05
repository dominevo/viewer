/**
 * DataListRow — one compact row of a {@link DataList}: a fixed-size thumbnail (image or glyph, with a
 * placeholder when there is none or it fails), a title and subtitle, trailing values and a status
 * dot or glyph. Presentational: the plugin decides what each slot says.
 */
import React, { memo, useState } from 'react'
import { Image, Pressable, StyleSheet, Text, View } from 'react-native'

import { CatalogIcon } from '../CatalogIcon.js'
import { ImageOff } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TABULAR, TYPOGRAPHY, type ColorTokens } from '../../theme/tokens.js'

export type DataListStatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral'

export interface DataListThumbnail {
  /** An image address; a failed load falls back to the glyph, then the placeholder. */
  readonly uri?: string
  /** Request headers for `uri` (the hub credential, see `useAuthHeaders`). */
  readonly headers?: Record<string, string>
  /** An icon-catalog key drawn when there is no image. */
  readonly glyph?: string
}

export interface DataListRowProps {
  readonly title: string
  readonly subtitle?: string
  readonly thumbnail?: DataListThumbnail
  /** Trailing values, stacked: the first reads strongest. */
  readonly values?: readonly string[]
  /** Anything else after the values (a chip, a chevron). */
  readonly trailing?: React.ReactNode
  readonly status?: DataListStatusTone
  /** An icon-catalog key drawn in the status colour instead of a dot. */
  readonly statusGlyph?: string
  /** Spoken for the status, which has no text of its own. */
  readonly statusLabel?: string
  readonly onPress?: () => void
  readonly testID?: string
}

export const DATA_LIST_THUMB_SIZE = 44

export function statusColor(colors: ColorTokens, tone: DataListStatusTone): string {
  return tone === 'neutral' ? colors.foregroundSubtle : colors[tone]
}

export const DataListRow = memo(function DataListRow({
  title,
  subtitle,
  thumbnail,
  values,
  trailing,
  status,
  statusGlyph,
  statusLabel,
  onPress,
  testID,
}: DataListRowProps): React.JSX.Element {
  const { colors } = useTheme()
  const [failedUri, setFailedUri] = useState<string | null>(null)
  const showImage = thumbnail?.uri !== undefined && thumbnail.uri !== failedUri
  const tone = status === undefined ? null : statusColor(colors, status)
  const a11y = [title, subtitle, ...(values ?? []), statusLabel].filter((s): s is string => s !== undefined && s !== '').join(', ')
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={onPress === undefined}
      accessibilityRole={onPress === undefined ? 'text' : 'button'}
      accessibilityLabel={a11y}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.surfaceHover : colors.surface }]}
    >
      {thumbnail !== undefined ? (
        <View style={[styles.thumb, { backgroundColor: colors.backgroundElevated }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {showImage ? (
            <Image
              source={{ uri: thumbnail.uri, ...(thumbnail.headers !== undefined ? { headers: thumbnail.headers } : {}) }}
              style={styles.thumbImage}
              resizeMode="cover"
              onError={() => {
                setFailedUri(thumbnail.uri ?? null)
              }}
            />
          ) : thumbnail.glyph !== undefined ? (
            <CatalogIcon iconKey={thumbnail.glyph} size={22} color={colors.foregroundMuted} />
          ) : (
            <ImageOff size={18} color={colors.foregroundDisabled} />
          )}
        </View>
      ) : null}
      <View style={styles.texts}>
        <Text numberOfLines={1} style={[styles.title, { color: colors.foreground }]}>
          {title}
        </Text>
        {subtitle !== undefined && subtitle !== '' ? (
          <Text numberOfLines={1} style={[styles.subtitle, { color: colors.foregroundMuted }]}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {values !== undefined && values.length > 0 ? (
        <View style={styles.values}>
          {values.map((value, index) => (
            <Text
              key={`${String(index)}:${value}`}
              numberOfLines={1}
              style={[index === 0 ? styles.valueMain : styles.valueExtra, TABULAR, { color: index === 0 ? colors.foreground : colors.foregroundMuted }]}
            >
              {value}
            </Text>
          ))}
        </View>
      ) : null}
      {trailing}
      {tone !== null ? (
        statusGlyph !== undefined ? (
          <CatalogIcon iconKey={statusGlyph} size={16} color={tone} />
        ) : (
          <View style={[styles.dot, { backgroundColor: tone }]} />
        )
      ) : null}
    </Pressable>
  )
})

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.lg,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.lg,
  },
  thumb: {
    width: DATA_LIST_THUMB_SIZE,
    height: DATA_LIST_THUMB_SIZE,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  thumbImage: { width: DATA_LIST_THUMB_SIZE, height: DATA_LIST_THUMB_SIZE },
  texts: { flex: 1, minWidth: 0, gap: SPACING.xs },
  title: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  subtitle: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.regular },
  values: { alignItems: 'flex-end', gap: SPACING.xs, flexShrink: 0 },
  valueMain: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  valueExtra: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.regular },
  dot: { width: 10, height: 10, borderRadius: RADIUS.pill },
})
