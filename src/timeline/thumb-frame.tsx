/**
 * The box a timeline picture is drawn in, and what it holds when there is no picture: the glyph of the entry's kind
 * on a tint of the kind's colour.
 */
import React from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'

import { useKindPaint } from '../../shared/palette.js'
import { Bird, Car, Dog, HelpCircle, User } from '../lib/icons.js'
import { THEME, withAlpha } from '../theme/tokens.js'

/** Placeholder behind a thumb while media loads. */
const THUMB_BACKDROP = { backgroundColor: withAlpha(THEME.dark.background, 0.3) }

/** The glyph's side, as a share of the box's shorter one. */
const GLYPH_FRACTION = 0.45

type IconComponent = React.ComponentType<{ size: number; color: string }>

/** The glyph of a detection class. */
function iconForClass(className: string): IconComponent {
  const lower = className.toLowerCase()
  if (lower === 'person' || lower === 'face') return User
  if (
    lower === 'car' ||
    lower === 'truck' ||
    lower === 'bus' ||
    lower === 'vehicle' ||
    lower === 'motorcycle' ||
    lower === 'bicycle'
  ) {
    return Car
  }
  if (lower === 'dog' || lower === 'cat' || lower === 'animal') return Dog
  if (lower === 'bird') return Bird
  return HelpCircle
}

export interface KindGlyphProps {
  readonly className: string
  readonly size: number
  readonly color: string
}

export function KindGlyph({ className, size, color }: KindGlyphProps): React.JSX.Element {
  return React.createElement(iconForClass(className), { size, color })
}

export interface ThumbFrameProps {
  readonly width: number
  readonly height: number
  readonly style?: StyleProp<ViewStyle>
  readonly accessibilityLabel?: string
  readonly children: React.ReactNode
}

export function ThumbFrame({ width, height, style, accessibilityLabel, children }: ThumbFrameProps): React.JSX.Element {
  return (
    <View accessibilityLabel={accessibilityLabel} style={[styles.container, { width, height }, THUMB_BACKDROP, style]}>
      {children}
    </View>
  )
}

export interface KindGlyphThumbProps {
  readonly className: string
  readonly width: number
  readonly height: number
}

/** An entry with no picture: its kind's glyph. */
export function KindGlyphThumb({ className, width, height }: KindGlyphThumbProps): React.JSX.Element {
  const accentColor = useKindPaint()(className)
  return (
    <ThumbFrame width={width} height={height} style={[styles.centred, { backgroundColor: accentColor + '1A' }]}>
      <KindGlyph className={className} size={Math.min(width, height) * GLYPH_FRACTION} color={accentColor} />
    </ThumbFrame>
  )
}

const styles = StyleSheet.create({
  container: { overflow: 'hidden' },
  centred: { alignItems: 'center', justifyContent: 'center' },
})
