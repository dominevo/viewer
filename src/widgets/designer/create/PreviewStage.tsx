import React, { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { useTheme } from '../../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../../theme/tokens.js'
import type { WidgetFamily, WidgetPlace } from '../create-flow.js'
import type { PreviewContent } from '../preview-content.js'
import type { PreviewLook } from '../preview-paint.js'
import { WidgetFamilyPreview, previewSize } from '../WidgetFamilyPreview.js'

/** The most a format is drawn tall, alone in its look and beside others, and the most it is enlarged. */
const TALLEST = { alone: 112, several: 84 } as const
const LARGEST = 2

/** The room of a look before the stage has measured itself: half of the narrowest phone's page. */
const LOOK_WIDTH = 132

/** The looks a place has. The lock screen draws every widget in one hue, so it has one. */
export function looksOf(place: WidgetPlace): readonly PreviewLook[] {
  return place === 'lock' ? ['oneHue'] : ['colour', 'oneHue']
}

/** How much a format is scaled to fit `width` and `height`. */
export function stageScale(size: { readonly width: number; readonly height: number }, width: number, height: number): number {
  return Math.min(width / size.width, height / size.height, LARGEST)
}

interface FormatProps {
  readonly place: WidgetPlace
  readonly family: WidgetFamily
  readonly content: PreviewContent
  readonly look: PreviewLook
  readonly width: number
  readonly tallest: number
}

function Format({ place, family, content, look, width, tallest }: FormatProps): React.JSX.Element {
  const size = previewSize(place, family)
  const preview = <WidgetFamilyPreview place={place} family={family} content={content} look={look} testID={`widget-preview-${family}-${look}`} />
  if (size === undefined) return <View style={styles.inline}>{preview}</View>
  const scale = stageScale(size, width, tallest)
  return (
    <View style={{ width: size.width * scale, height: size.height * scale }}>
      <View style={[styles.inner, size, { transform: [{ scale }] }]}>{preview}</View>
    </View>
  )
}

export interface PreviewFaceProps {
  readonly caption: string
  readonly children: React.ReactNode
  readonly testID?: string
}

/** The dark ground a lock-screen or Watch preview stands on, with its caption: the stage's own, for a preview that is not a design. */
export function PreviewFace({ caption, children, testID }: PreviewFaceProps): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={[styles.face, styles.look, styles.alone, { backgroundColor: colors.mediaBlack }]} testID={testID}>
      {children}
      <Text style={[styles.caption, { color: colors.onPicture }]}>{caption}</Text>
    </View>
  )
}

export interface PreviewStageProps {
  readonly place: WidgetPlace
  /** One format, or every one a widget saved with several has. */
  readonly families: readonly WidgetFamily[]
  readonly content: PreviewContent
}

/** The pinned preview of a design: what its slot draws, in its colours and beside it as a night or tinted face paints it. */
export function PreviewStage({ place, families, content }: PreviewStageProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [measured, setMeasured] = useState<number | null>(null)
  const looks = looksOf(place)
  const width = measured === null ? LOOK_WIDTH : (measured - SPACING.lg * (looks.length - 1)) / looks.length
  const tallest = families.length > 1 ? TALLEST.several : TALLEST.alone
  const dark = place !== 'home'
  const caption = (look: PreviewLook): string => t(place === 'lock' ? 'v2.widgets.preview.lockNote' : look === 'colour' ? 'v2.widgets.preview.colour' : place === 'watch' ? 'v2.widgets.preview.night' : 'v2.widgets.preview.tinted')
  return (
    <View style={dark ? [styles.face, { backgroundColor: colors.mediaBlack }] : null} testID="widget-preview">
      <View style={styles.looks} onLayout={(event) => setMeasured(event.nativeEvent.layout.width)}>
        {looks.map((look) => (
          <View key={look} style={styles.look} testID={`widget-preview-look-${look}`}>
            <View style={styles.formats}>
              {families.map((family) => <Format key={family} place={place} family={family} content={content} look={look} width={width} tallest={tallest} />)}
            </View>
            <Text style={[styles.caption, { color: dark ? colors.onPicture : colors.foregroundMuted }]}>{caption(look)}</Text>
          </View>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  face: { borderRadius: RADIUS.xl, paddingVertical: SPACING.lg, paddingHorizontal: SPACING.md },
  looks: { flexDirection: 'row', gap: SPACING.lg },
  look: { flex: 1, minWidth: 0, alignItems: 'center', gap: SPACING.md },
  // A face that is the whole stage is as tall as what it holds. Spelled out: on the web `flex: 0` alone is a basis of
  // nothing, and the face closes over its own padding.
  alone: { flexGrow: 0, flexShrink: 0, flexBasis: 'auto' },
  // The two captions stand on one line even when one look is taller.
  formats: { flexGrow: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: SPACING.md },
  inline: { minHeight: TYPOGRAPHY.size.lg, justifyContent: 'center' },
  inner: { position: 'absolute', left: 0, top: 0, transformOrigin: 'top left' },
  caption: { fontSize: TYPOGRAPHY.size.xs, textAlign: 'center' },
})
