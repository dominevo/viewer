/**
 * FileTile — the small picture of one file: its own picture when it has one, else its kind's glyph on the
 * surface (never a broken-image mark). A missing file is a dashed tile with the file-x glyph. `selected`
 * draws the primary border; `duration` sits bottom-right and the kind glyph bottom-left (not on a still).
 * Promoted from the notifications app's local tile (planning#1289).
 */
import React, { useState } from 'react'
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'
import { Image } from 'expo-image'
import { Clapperboard, FileX, Image as ImageGlyph, Radio, Video, Volume2, type LucideIcon } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TABULAR, TYPOGRAPHY, mediaScrim } from '../../theme/tokens.js'
import type { GalleryKind } from '../media/media-gallery-model.js'

/** The kind's glyph. A still has none drawn in the corner (the picture says it). */
export const FILE_KIND_ICON: Readonly<Record<GalleryKind, LucideIcon>> = {
  live: Radio,
  still: ImageGlyph,
  gif: Clapperboard,
  clip: Video,
  audio: Volume2,
  crop: ImageGlyph,
}

/** Tile size (pt), the strip's. */
export const FILE_TILE_WIDTH = 84
export const FILE_TILE_HEIGHT = 56

const GLYPH = 18
const CORNER_GLYPH = 12

export interface FileTileProps {
  readonly kind: GalleryKind
  readonly uri?: string
  readonly headers?: Record<string, string>
  readonly missing?: boolean
  readonly selected?: boolean
  readonly duration?: string
  readonly label: string
  readonly onPress?: () => void
  readonly style?: StyleProp<ViewStyle>
  readonly testID?: string
}

export function FileTile({ kind, uri, headers, missing = false, selected = false, duration, label, onPress, style, testID }: FileTileProps): React.JSX.Element {
  const { colors } = useTheme()
  const [broken, setBroken] = useState(false)
  const KindIcon = FILE_KIND_ICON[kind]
  const showPicture = !missing && uri !== undefined && !broken
  const border = selected ? colors.primary : colors.border
  const body = (
    <View
      style={[
        styles.tile,
        { backgroundColor: colors.surface, borderColor: border, borderStyle: missing ? 'dashed' : 'solid' },
        style,
      ]}
    >
      {showPicture ? (
        <Image
          source={headers === undefined ? { uri } : { uri, headers }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          onError={() => setBroken(true)}
        />
      ) : missing ? (
        <FileX size={GLYPH} color={colors.foregroundMuted} />
      ) : (
        <KindIcon size={GLYPH} color={colors.foregroundMuted} />
      )}
      {kind !== 'still' && !missing ? (
        <View style={[styles.corner, styles.left, { backgroundColor: mediaScrim(colors) }]}>
          <KindIcon size={CORNER_GLYPH} color={colors.foreground} />
        </View>
      ) : null}
      {duration !== undefined && !missing ? (
        <View style={[styles.corner, styles.right, { backgroundColor: mediaScrim(colors) }]}>
          <Text style={[styles.duration, TABULAR, { color: colors.foreground }]}>{duration}</Text>
        </View>
      ) : null}
    </View>
  )
  if (onPress === undefined) return body
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }} onPress={onPress} testID={testID}>
      {body}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  tile: {
    width: FILE_TILE_WIDTH,
    height: FILE_TILE_HEIGHT,
    borderRadius: RADIUS.md,
    borderWidth: 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  corner: { position: 'absolute', bottom: SPACING.sm, borderRadius: RADIUS.sm, paddingHorizontal: SPACING.sm, paddingVertical: SPACING.xs },
  left: { left: SPACING.sm },
  right: { right: SPACING.sm },
  duration: { fontSize: TYPOGRAPHY.size.xs, fontWeight: TYPOGRAPHY.weight.medium },
})
