// i18n-ok-file: sample fixture text of the design gallery (planning#1208); never shown to an operator
/** What an app draws its own controls with (planning#1696): a value dragged on a tile or on a tall slider, the dial, a filled trend. */
import React, { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'

import { ClimateDial, type ClimateDialProps, type ClimateDialValue } from '../../components/ui/ClimateDial.js'
import { Sparkline, type SparklineProps } from '../../components/ui/Sparkline.js'
import { useValueDrag } from '../../components/ui/use-value-drag.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SKY, SPACING, TABULAR, TYPOGRAPHY, withAlpha, type ColorTokens } from '../../theme/tokens.js'
import type { GalleryEntry } from '../gallery-types.js'

const UI = 'src/components/ui/'
const DRAG = `${UI}use-value-drag.ts`
const DIAL = `${UI}ClimateDial.tsx`
const SPARK = `${UI}Sparkline.tsx`

/** One column and one row of a dashboard on a phone. */
const COLUMN = 174
const ROW = 82
const SLATS = 13
const TALL = { width: 128, height: 300 } as const
const WASH = 0.4
const RANGE = { min: 7, max: 30, step: 0.5 } as const
const DAY = [19.8, 19.7, 19.9, 20.4, 20.9, 20.7, 20.8, 21.4, 22.1, 21.8, 21.4]
const DAY_WITH_GAP = [19.8, 19.7, 19.9, 20.4, null, null, 20.8, 21.4, 22.1, null, 21.4]

type ColorKey = 'primary' | 'info' | 'heat'

interface LevelProps {
  readonly name: string
  readonly start: number | null
  readonly color: ColorKey
  readonly disabled?: boolean
}

const percent = (value: number | null): string => (value === null ? 'Unknown' : `${value}%`)

function LevelTile({ name, start, color, disabled }: LevelProps): React.JSX.Element {
  const { colors } = useTheme()
  const [value, setValue] = useState(start)
  const drag = useValueDrag({ value, min: 0, max: 100, step: 1, label: name, valueText: percent(value), onCommit: setValue, disabled })
  const width = `${(drag.fraction ?? 0) * 100}%` as const
  return (
    <View {...drag.bind([styles.tile, styles.level, { backgroundColor: colors.surfaceHover }, disabled ? styles.disabled : null])}>
      <View style={[styles.fill, { width, backgroundColor: withAlpha(colors[color], WASH) }]} />
      <View style={[styles.edge, { width, backgroundColor: colors[color] }]} />
      <Text style={[styles.name, { color: colors.foreground }]}>{name}</Text>
      <Text style={[styles.small, TABULAR, { color: colors.foreground }]}>{percent(drag.shown)}</Text>
    </View>
  )
}

function TallSlider({ name, start }: { readonly name: string; readonly start: number }): React.JSX.Element {
  const { colors } = useTheme()
  const [value, setValue] = useState(start)
  const drag = useValueDrag({ axis: 'y', start: 'finger', value, min: 0, max: 100, step: 1, label: name, valueText: percent(value), onCommit: setValue })
  return (
    <View style={styles.tall}>
      <View {...drag.bind([styles.tallTrack, { backgroundColor: colors.surfaceHover }])}>
        <View style={[styles.tallFill, { height: `${(drag.fraction ?? 0) * 100}%`, backgroundColor: colors.primary }]} />
      </View>
      <Text style={[styles.number, TABULAR, { color: colors.foreground }]}>{percent(drag.shown)}</Text>
    </View>
  )
}

/** A blind over the sky behind it, from tokens that were there. */
function Blind({ start }: { readonly start: number }): React.JSX.Element {
  const { colors } = useTheme()
  const [value, setValue] = useState(start)
  const drag = useValueDrag({ axis: 'y', start: 'finger', value, min: 0, max: 100, step: 1, label: 'Balcony', valueText: percent(value), onCommit: setValue })
  return (
    <View {...drag.bind([styles.blind, { backgroundColor: SKY.clearTop }])}>
      <View style={[styles.horizon, { backgroundColor: SKY.clearBottom }]} />
      <View style={[styles.slats, { height: `${(1 - (drag.fraction ?? 0)) * 100}%` }]}>
        {Array.from({ length: SLATS }, (_, index) => (
          <View key={index} style={[styles.slat, { backgroundColor: colors.foregroundSubtle, borderBottomColor: colors.neutralFill }]} />
        ))}
      </View>
    </View>
  )
}

type DialProps = Pick<ClimateDialProps, 'activity' | 'current' | 'target' | 'band' | 'movable' | 'size'> & { readonly tone: ColorKey }

const degrees = (value: number | null): string => (value === null ? '—' : `${value.toFixed(1)}°`)
const goal = (value: ClimateDialValue): string => (value.kind === 'target' ? degrees(value.target) : `${degrees(value.low)} – ${degrees(value.high)}`)

function DialTile({ tone, target, band = null, current, ...rest }: DialProps): React.JSX.Element {
  const { colors } = useTheme()
  const first: ClimateDialValue | null = band !== null ? { kind: 'band', ...band } : target === null ? null : { kind: 'target', target }
  const [sent, setSent] = useState(first)
  const [preview, setPreview] = useState<ClimateDialValue | null>(null)
  const shown = preview ?? sent
  return (
    <View style={[styles.tile, styles.dial, { backgroundColor: colors.surfaceHover }]}>
      <ClimateDial
        {...rest}
        label="Climate"
        valueText={shown === null ? degrees(current) : goal(shown)}
        range={RANGE}
        current={current}
        target={sent?.kind === 'target' ? sent.target : null}
        band={sent?.kind === 'band' ? sent : null}
        color={colors[tone]}
        background={colors.surfaceHover}
        onPreview={setPreview}
        onCommit={setSent}
      >
        <Text style={[styles.number, TABULAR, { color: colors.foreground }]}>{degrees(current)}</Text>
        {shown === null ? null : <Text style={[styles.small, TABULAR, { color: colors.foregroundMuted }]}>{goal(shown)}</Text>}
      </ClimateDial>
    </View>
  )
}

function TrendTile(props: Pick<SparklineProps, 'samples' | 'tone'>): React.JSX.Element {
  const { colors }: { readonly colors: ColorTokens } = useTheme()
  return (
    <View style={[styles.tile, styles.trend, { backgroundColor: colors.surfaceHover }]}>
      <Text style={[styles.number, styles.trendText, TABULAR, { color: colors.foreground }]}>21.4°</Text>
      <Sparkline {...props} fill height={62} label="Temperature today" />
    </View>
  )
}

export const CONTROL_ENTRIES: readonly GalleryEntry[] = [
  { file: DRAG, component: 'ValueDrag', variant: 'tile', state: 'lit', render: () => <LevelTile name="Wall lamp" start={40} color="primary" /> },
  { file: DRAG, component: 'ValueDrag', variant: 'tile', state: 'full', render: () => <LevelTile name="Volume" start={100} color="info" /> },
  { file: DRAG, component: 'ValueDrag', variant: 'tile', state: 'unknown', render: () => <LevelTile name="Wall lamp" start={null} color="primary" /> },
  { file: DRAG, component: 'ValueDrag', variant: 'tile', state: 'disabled', render: () => <LevelTile name="Wall lamp" start={40} color="primary" disabled /> },
  { file: DRAG, component: 'ValueDrag', variant: 'tall', state: 'default', render: () => <TallSlider name="Sofa" start={72} /> },
  { file: DRAG, component: 'ValueDrag', variant: 'blind', state: 'half-open', render: () => <Blind start={50} /> },
  { file: DIAL, component: 'ClimateDial', variant: 'target', state: 'works', render: () => <DialTile tone="heat" activity="works" current={18.5} target={22} movable /> },
  { file: DIAL, component: 'ClimateDial', variant: 'target', state: 'waits', render: () => <DialTile tone="heat" activity="waits" current={18.5} target={22} movable /> },
  { file: DIAL, component: 'ClimateDial', variant: 'band', state: 'works', render: () => <DialTile tone="primary" activity="works" current={21} target={null} band={{ low: 20, high: 24 }} movable /> },
  { file: DIAL, component: 'ClimateDial', variant: 'ring', state: 'works', render: () => <DialTile tone="info" activity="ring" current={24} target={null} /> },
  { file: DIAL, component: 'ClimateDial', variant: 'target', state: 'off', render: () => <DialTile tone="heat" activity="off" current={19} target={22} /> },
  { file: DIAL, component: 'ClimateDial', variant: 'small', state: 'works', render: () => <DialTile tone="info" activity="works" current={26} target={23} movable size={144} /> },
  { file: SPARK, component: 'Sparkline', variant: 'fill', state: 'default', render: () => <TrendTile samples={DAY} tone="info" /> },
  { file: SPARK, component: 'Sparkline', variant: 'fill', state: 'gap', render: () => <TrendTile samples={DAY_WITH_GAP} tone="heat" /> },
  { file: SPARK, component: 'Sparkline', variant: 'fill', state: 'empty', render: () => <TrendTile samples={[]} tone="info" /> },
]

const styles = StyleSheet.create({
  tile: { borderRadius: RADIUS.tile, overflow: 'hidden' },
  disabled: { opacity: 0.5 },
  level: { width: COLUMN, height: ROW, justifyContent: 'center', paddingHorizontal: SPACING['2xl'] },
  fill: { position: 'absolute', top: 0, bottom: 0, left: 0, pointerEvents: 'none' },
  edge: { position: 'absolute', bottom: 0, left: 0, height: SPACING.sm, pointerEvents: 'none' },
  name: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.medium },
  small: { fontSize: TYPOGRAPHY.size.sm },
  number: { fontSize: TYPOGRAPHY.size.xxl, fontWeight: TYPOGRAPHY.weight.bold },
  tall: { alignItems: 'center', gap: SPACING.md },
  tallTrack: { ...TALL, borderRadius: RADIUS.tile, overflow: 'hidden', justifyContent: 'flex-end' },
  tallFill: { pointerEvents: 'none' },
  blind: { width: COLUMN / 2, height: ROW, borderRadius: RADIUS.xl, overflow: 'hidden' },
  horizon: { position: 'absolute', right: 0, bottom: 0, left: 0, height: '50%', pointerEvents: 'none' },
  slats: { position: 'absolute', top: 0, right: 0, left: 0, overflow: 'hidden', pointerEvents: 'none' },
  slat: { height: SPACING.md, borderBottomWidth: SPACING.xs },
  dial: { alignSelf: 'flex-start', padding: SPACING.xl },
  trend: { width: COLUMN, height: COLUMN, justifyContent: 'space-between' },
  trendText: { padding: SPACING.xl },
})
