import React, { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { CatalogIcon } from '../../components/CatalogIcon.js'
import { useTheme } from '../../theme/theme-provider.js'
import { ICON, RADIUS, SPACING, TYPOGRAPHY, withAlpha, type ColorTokens } from '../../theme/tokens.js'
import type { WidgetPlace } from '../designer/create-flow.js'
import { INK_LEVEL } from '../designer/preview-metrics.js'
import type { PreviewLook } from '../designer/preview-paint.js'
import { looksOf, stageScale } from '../designer/create/PreviewStage.js'
import { previewSize } from '../designer/WidgetFamilyPreview.js'
import { accessorySample, homeSample, type SampleBlock, type SampleRow, type SampleTone } from './system-sample.js'
import type { SystemFamily, SystemView } from './system-widget.js'

/** The most a format is drawn tall in the pinned stage. */
const TALLEST: Readonly<Record<'large' | 'other', number>> = { large: 176, other: 132 }
/** The room of a look before the stage has measured itself. */
const LOOK_WIDTH = 132

type Ink = Readonly<Record<SampleTone, string>> & { readonly track: string }

/** Its own colours, or one hue in steps of opacity (`SystemPaint` in Swift). */
function inkFor(colors: ColorTokens, place: WidgetPlace, look: PreviewLook): Ink {
  if (look === 'colour') {
    return { text: colors.foreground, muted: colors.foregroundMuted, success: colors.success, warning: colors.warning, danger: colors.danger, track: colors.border }
  }
  const hue = place === 'watch' ? colors.danger : place === 'home' ? colors.primary : colors.onPicture
  return { text: hue, muted: withAlpha(hue, INK_LEVEL.muted), success: hue, warning: hue, danger: hue, track: withAlpha(hue, INK_LEVEL.track) }
}

function Bar({ fraction, color, track }: { readonly fraction: number; readonly color: string; readonly track: string }): React.JSX.Element {
  return (
    <View style={[styles.track, { backgroundColor: track }]}>
      <View style={[styles.fill, { backgroundColor: color, width: `${Math.round(fraction * 100)}%` }]} />
    </View>
  )
}

function RowLine({ row, half, ink }: { readonly row: SampleRow; readonly half: boolean; readonly ink: Ink }): React.JSX.Element {
  return (
    <View style={[styles.row, half ? styles.half : null]}>
      <Text numberOfLines={1} style={[styles.name, { color: ink.text }]}>{row.name}</Text>
      {row.bar === undefined ? null : <View style={styles.rowBar}><Bar fraction={row.bar} color={ink[row.tone]} track={ink.track} /></View>}
      <Text numberOfLines={1} style={[styles.value, { color: row.bar === undefined ? ink[row.tone] : ink.muted }]}>{row.value}</Text>
    </View>
  )
}

/** `sectioned`: rows stay close under their own title and the free height goes between the sections. */
function Block({ block, sectioned, ink }: { readonly block: SampleBlock; readonly sectioned: boolean; readonly ink: Ink }): React.JSX.Element {
  switch (block.kind) {
    case 'rows':
      return (
        <View style={[block.columns === 2 ? styles.columns : styles.rows, sectioned ? styles.close : null]}>
          {block.rows.map((row) => <RowLine key={row.name} row={row} half={block.columns === 2} ink={ink} />)}
        </View>
      )
    case 'section':
      return <View style={styles.section}><Head icon={block.icon} iconTone={block.tone} title={block.title} total={block.total} tone={block.tone} ink={ink} /></View>
    case 'tiles':
      return (
        <View style={styles.tiles}>
          {block.tiles.map((tile) => (
            <View key={tile.icon} style={[styles.tile, block.labelled ? styles.third : styles.halfTile]}>
              <View style={styles.tileValue}>
                <CatalogIcon iconKey={tile.icon} size={ICON.sm} color={ink[tile.tone]} />
                <Text style={[styles.number, { color: ink[tile.tone] }]}>{tile.value}</Text>
              </View>
              {block.labelled ? <Text numberOfLines={1} style={[styles.label, { color: ink.muted }]}>{tile.label}</Text> : null}
            </View>
          ))}
        </View>
      )
    case 'headline':
      return (
        <View style={styles.headline}>
          <Text style={[styles.big, { color: ink[block.tone] }]}>{block.value}</Text>
          <Text numberOfLines={1} style={[styles.label, { color: ink.muted }]}>{block.caption}</Text>
        </View>
      )
    case 'bar':
      return (
        <View style={styles.bar}>
          <Bar fraction={block.fraction} color={ink[block.tone]} track={ink.track} />
          <Text numberOfLines={1} style={[styles.label, { color: ink.muted }]}>{block.caption}</Text>
        </View>
      )
  }
}

interface HeadProps {
  readonly icon: string
  readonly iconTone: SampleTone
  readonly title: string
  readonly total?: string
  readonly note?: string
  readonly tone: SampleTone
  readonly ink: Ink
}

function Head({ icon, iconTone, title, total, note, tone, ink }: HeadProps): React.JSX.Element {
  return (
    <View style={styles.head}>
      <CatalogIcon iconKey={icon} size={ICON.sm} color={ink[iconTone]} />
      <Text numberOfLines={1} style={[styles.title, { color: ink.text }]}>{title}</Text>
      {note === undefined ? null : <Text numberOfLines={1} style={[styles.label, { color: ink.muted }]}>{note}</Text>}
      {total === undefined ? null : <Text style={[styles.total, { color: ink[tone] }]}>{total}</Text>}
    </View>
  )
}

interface FaceProps {
  readonly place: WidgetPlace
  readonly family: SystemFamily
  readonly view: SystemView
  readonly look: PreviewLook
}

function Face({ place, family, view, look }: FaceProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const ink = inkFor(colors, place, look)
  if (place === 'home') {
    const sample = homeSample(view, family, t)
    const sectioned = sample.blocks.some((block) => block.kind === 'section')
    return (
      <View style={[styles.home, { backgroundColor: colors.background, borderColor: colors.border }]}>
        <Head icon={sample.icon} iconTone={sample.iconTone} title={sample.title} {...(sample.total === undefined ? {} : { total: sample.total })} {...(sample.note === undefined ? {} : { note: sample.note })} tone={sample.tone} ink={ink} />
        {sample.blocks.map((block, index) => <Block key={`${block.kind}-${String(index)}`} block={block} sectioned={sectioned} ink={ink} />)}
      </View>
    )
  }
  const sample = accessorySample(view, t)
  if (family === 'accessoryInline') {
    return (
      <View style={styles.inline}>
        <CatalogIcon iconKey={sample.icon} size={ICON.sm} color={ink.text} />
        <Text numberOfLines={1} style={[styles.inlineText, { color: ink.text }]}>{sample.lines.slice(0, 2).join(': ')}</Text>
      </View>
    )
  }
  if (family === 'accessoryRectangular') {
    return (
      <View style={styles.rectangle}>
        {sample.lines.map((line, index) => (
          <Text key={line} numberOfLines={1} style={[index === 0 ? styles.title : styles.name, styles.line, { color: index === 0 ? ink.text : ink.muted }]}>{line}</Text>
        ))}
      </View>
    )
  }
  // The corner of a watch face writes its figure in the colour of the face, whatever it says.
  const figure = family === 'accessoryCorner' ? ink.text : ink[sample.tone]
  return (
    <View style={[styles.circle, { backgroundColor: ink.track }]}>
      <CatalogIcon iconKey={sample.icon} size={ICON.sm} color={ink.text} />
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.short, { color: figure }]}>{sample.short}</Text>
    </View>
  )
}

export interface SystemPreviewProps {
  readonly place: WidgetPlace
  readonly family: SystemFamily
  readonly view: SystemView
}

/** The pinned preview of a system widget: the one slot it is made for, in its colours and beside it in one hue, with example numbers. */
export function SystemPreview({ place, family, view }: SystemPreviewProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [measured, setMeasured] = useState<number | null>(null)
  const looks = looksOf(place)
  const width = measured === null ? LOOK_WIDTH : (measured - SPACING.lg * (looks.length - 1)) / looks.length
  const size = previewSize(place, family)
  const scale = size === undefined ? 1 : stageScale(size, width, family === 'large' ? TALLEST.large : TALLEST.other)
  const dark = place !== 'home'
  const caption = (look: PreviewLook): string =>
    t(place === 'lock' ? 'v2.widgets.preview.lockNote' : look === 'colour' ? 'v2.widgets.preview.colour' : place === 'watch' ? 'v2.widgets.preview.night' : 'v2.widgets.preview.tinted')
  const inkOnStage = dark ? colors.onPicture : colors.foregroundMuted
  return (
    <View style={[styles.stage, dark ? [styles.dark, { backgroundColor: colors.mediaBlack }] : null]} testID="system-preview">
      <View style={styles.looks} onLayout={(event) => setMeasured(event.nativeEvent.layout.width)}>
        {looks.map((look) => (
          <View key={look} style={styles.look} testID={`system-preview-${look}`}>
            {size === undefined ? (
              <Face place={place} family={family} view={view} look={look} />
            ) : (
              <View style={{ width: size.width * scale, height: size.height * scale }}>
                <View style={[styles.inner, size, { transform: [{ scale }] }]}>
                  <Face place={place} family={family} view={view} look={look} />
                </View>
              </View>
            )}
            <Text style={[styles.caption, { color: inkOnStage }]}>{caption(look)}</Text>
          </View>
        ))}
      </View>
      <Text style={[styles.caption, { color: inkOnStage }]} testID="system-preview-example">{t('v2.widgets.system.example')}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  stage: { gap: SPACING.md },
  dark: { borderRadius: RADIUS.xl, paddingVertical: SPACING.lg, paddingHorizontal: SPACING.md },
  looks: { flexDirection: 'row', gap: SPACING.lg },
  look: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'flex-end', gap: SPACING.md },
  inner: { position: 'absolute', left: 0, top: 0, transformOrigin: 'top left' },
  caption: { fontSize: TYPOGRAPHY.size.xs, textAlign: 'center' },
  home: { flex: 1, borderRadius: RADIUS.xl, borderWidth: StyleSheet.hairlineWidth, padding: SPACING.lg, gap: SPACING.sm, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  title: { flex: 1, fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  total: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.bold },
  rows: { flex: 1, justifyContent: 'space-between' },
  columns: { flexGrow: 1, flexDirection: 'row', flexWrap: 'wrap', columnGap: SPACING.xl, alignContent: 'space-between' },
  close: { flexGrow: 0, rowGap: SPACING.md },
  section: { marginTop: 'auto' },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  half: { flexBasis: '45%', flexGrow: 1 },
  rowBar: { width: 72 },
  name: { flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.size.sm },
  value: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
  tiles: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignContent: 'space-around' },
  tile: { gap: SPACING.xs },
  third: { width: '33%' },
  halfTile: { width: '50%' },
  tileValue: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  number: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.medium },
  label: { fontSize: TYPOGRAPHY.size.xs },
  headline: { flex: 1, justifyContent: 'center' },
  big: { fontSize: TYPOGRAPHY.size.xxxl, fontWeight: TYPOGRAPHY.weight.bold },
  bar: { gap: SPACING.xs },
  track: { height: SPACING.sm, borderRadius: RADIUS.pill, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: RADIUS.pill },
  inline: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  inlineText: { fontSize: TYPOGRAPHY.size.sm },
  rectangle: { flex: 1, justifyContent: 'center' },
  line: { flex: 0 },
  circle: { flex: 1, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  short: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.bold },
})
