import React, { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { SegmentedControl } from '../../../components/ui/SegmentedControl.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../../theme/tokens.js'
import { formatsOf, type WidgetFamily, type WidgetPlace } from '../create-flow.js'
import type { PreviewContent } from '../preview-content.js'
import type { PreviewLook } from '../preview-paint.js'
import { WidgetFamilyPreview, previewSize } from '../WidgetFamilyPreview.js'

/** How much smaller than the device each place is drawn, so every format fits side by side on a phone. */
const STAGE_SCALE: Readonly<Record<WidgetPlace, number>> = { home: 0.62, lock: 0.9, watch: 1 }

interface FormatProps {
  readonly place: WidgetPlace
  readonly family: WidgetFamily
  readonly content: PreviewContent
  readonly look: PreviewLook
}

function Format({ place, family, content, look }: FormatProps): React.JSX.Element {
  const size = previewSize(place, family)
  const preview = <WidgetFamilyPreview place={place} family={family} content={content} look={look} testID={`widget-preview-${family}`} />
  if (size === undefined) return <View style={styles.inline}>{preview}</View>
  const scale = STAGE_SCALE[place]
  return (
    <View style={{ width: size.width * scale, height: size.height * scale }}>
      <View style={[styles.inner, size, { transform: [{ scale }] }]}>{preview}</View>
    </View>
  )
}

/**
 * The pinned preview of a design: every format of its place side by side, in colour or as a night or tinted face paints
 * them. The lock screen has one look only, so it offers no switch.
 */
export function PreviewStage({ place, content }: Pick<FormatProps, 'place' | 'content'>): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [look, setLook] = useState<PreviewLook>('colour')
  const formats = formatsOf(place)
  const inline = formats.filter((family) => previewSize(place, family) === undefined)
  const sized = formats.filter((family) => previewSize(place, family) !== undefined)
  const row = (families: readonly WidgetFamily[]): React.JSX.Element => (
    <View style={styles.row}>
      {families.map((family) => <Format key={family} place={place} family={family} content={content} look={look} />)}
    </View>
  )
  return (
    <View style={styles.root} testID="widget-preview">
      <View style={place === 'home' ? null : [styles.face, { backgroundColor: colors.mediaBlack }]}>
        {inline.length > 0 ? row(inline) : null}
        {row(sized)}
      </View>
      {place === 'lock' ? (
        <Text style={[styles.note, { color: colors.foregroundMuted }]}>{t('v2.widgets.preview.lockNote')}</Text>
      ) : (
        <SegmentedControl<PreviewLook>
          size="sm"
          options={[
            { value: 'colour', label: t('v2.widgets.preview.colour') },
            { value: 'oneHue', label: t(place === 'watch' ? 'v2.widgets.preview.night' : 'v2.widgets.preview.tinted') },
          ]}
          value={look}
          onChange={setLook}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: SPACING.md },
  face: { borderRadius: RADIUS.xl, paddingVertical: SPACING.lg, paddingHorizontal: SPACING.md, gap: SPACING.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: SPACING.lg },
  inline: { minHeight: TYPOGRAPHY.size.lg, justifyContent: 'center' },
  inner: { position: 'absolute', left: 0, top: 0, transformOrigin: 'top left' },
  note: { fontSize: TYPOGRAPHY.size.xs, textAlign: 'center' },
})
