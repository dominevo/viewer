/** One value over a period in its own card: its name and figure, the drawing, the period before. */
import React, { useMemo, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Button } from '../../../components/ui/Button.js'
import { SkeletonBox } from '../../../components/ui/SkeletonBox.js'
import type { Translate } from '../../../data/export-format.js'
import type { DeviceTone } from '../../../hero/device-tone.js'
import { toneColor } from '../../../hero/hero-view.js'
import { useDateLocale } from '../../../lib/date-locale.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY, type ColorTokens } from '../../../theme/tokens.js'
import { PageCard } from '../../PageCard.js'
import { lengthText } from '../run-model.js'
import { drawingOf, isEmptyDrawing, type Drawing } from './chart-data.js'
import { ChartPlot } from './ChartPlot.js'
import { beforeText, figureText, readingText, stateText, statesText, type ChartWording } from './chart-words.js'
import { windowBefore, type TimeWindow } from './chart-window.js'
import type { Series } from './series.js'
import { useChartRead } from './use-charts.js'

export interface ChartCardProps {
  readonly deviceId: number
  readonly series: Series
  /** Reads the period before too. */
  readonly compare: boolean
  readonly window: TimeWindow
  readonly now: number
  readonly tone: DeviceTone
  /** Replaces the name and its figure (the page's "last 24 hours"). */
  readonly title?: string
  readonly testID?: string
}

/** States that are the absence of what the device does: the bare track. */
const QUIET: readonly string[] = ['false', 'off', 'idle', 'none', 'closed', 'standby', 'unknown']

function laneInks(states: readonly string[], ink: string, colors: ColorTokens): ReadonlyMap<string, string> {
  const inks = [...new Set([ink, colors.primary, colors.info, colors.success, colors.warning, colors.foregroundMuted])]
  return new Map(states.filter((s) => !QUIET.includes(s)).map((s, i) => [s, inks[i % inks.length] ?? ink]))
}

export function ChartCard({ deviceId, series, compare, window, now, tone, title, testID }: ChartCardProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const language = useDateLocale()
  const [at, setAt] = useState<number | null>(null)
  const read = useChartRead(deviceId, series, window)
  const previous = useMemo(() => windowBefore(window), [window])
  const before = useChartRead(deviceId, series, compare ? previous : null)
  const translate: Translate = (key, opts) => t(key, opts)
  const wording: ChartWording = { t: translate, language }
  const answer = read.status === 'ok' ? read.answer : null
  const beforeAnswer = compare && before.status === 'ok' ? before.answer : null
  const drawing = useMemo(() => (answer === null ? null : drawingOf(series, answer, window, now)), [answer, now, series, window])
  const past = useMemo(() => (beforeAnswer === null ? null : drawingOf(series, beforeAnswer, previous, now)), [beforeAnswer, now, previous, series])
  const id = testID ?? `device-chart-${series.id}`

  const states = drawing?.kind === 'states'
  const deviceInk = toneColor(tone === 'muted' ? 'primary' : tone, colors)
  // A temperature is warm on every device; a state is the device's own colour.
  const ink = states ? deviceInk : series.unit === '°C' || series.unit === '°F' ? colors.heat : colors.primary
  const figure = drawing === null ? null : figureText(series, drawing, wording)
  const heading = at !== null && drawing !== null ? `${series.name} · ${readingText(series, drawing, at, window, wording)}` : (title ?? (figure === null ? series.name : `${series.name} · ${figure}`))

  return (
    <PageCard title={heading} testID={id}>
      {read.status === 'pending' ? <SkeletonBox style={styles.placeholder} /> : null}
      {read.status === 'refused' ? <Text style={[styles.note, { color: colors.foregroundMuted }]}>{t('v2.devicePage.charts.onlyAdmin')}</Text> : null}
      {read.status === 'error' ? (
        <View style={styles.failed}>
          <Text accessibilityRole="alert" style={[styles.note, { color: colors.danger }]}>
            {t('v2.devicePage.charts.failed')}
          </Text>
          <Button kind="neutral" label={t('common.retry')} onPress={read.retry} testID={`${id}-retry`} />
        </View>
      ) : null}
      {drawing !== null && isEmptyDrawing(drawing) ? <Text style={[styles.note, { color: colors.foregroundMuted }]}>{t('v2.devicePage.charts.nothingHere')}</Text> : null}
      {drawing !== null && !isEmptyDrawing(drawing) ? (
        <Drawn series={series} drawing={drawing} past={past} window={window} ink={ink} at={at} onAt={setAt} ticks={title === undefined} wording={wording} testID={`${id}-plot`} />
      ) : null}
      {answer?.cut === true || beforeAnswer?.cut === true ? (
        <Text style={[styles.note, { color: colors.foregroundMuted }]} testID={`${id}-cut`}>
          {t('v2.devicePage.charts.cut')}
        </Text>
      ) : null}
      {!compare || before.status === 'pending' || before.status === 'refused' ? null : (
        <Text style={[styles.note, { color: colors.foregroundMuted }]} testID={`${id}-before`}>
          {past === null ? t('v2.devicePage.charts.beforeUnknown') : beforeText(series, past, wording)}
        </Text>
      )}
    </PageCard>
  )
}

interface DrawnProps {
  readonly series: Series
  readonly drawing: Drawing
  readonly past: Drawing | null
  readonly window: TimeWindow
  readonly ink: string
  readonly at: number | null
  readonly onAt: (at: number | null) => void
  readonly ticks: boolean
  readonly wording: ChartWording
  readonly testID: string
}

function Drawn({ series, drawing, past, window, ink, wording, ...plot }: DrawnProps): React.JSX.Element {
  const { colors } = useTheme()
  const inks = drawing.kind === 'states' ? laneInks(drawing.totals.map(([state]) => state), ink, colors) : new Map<string, string>()
  const span = window.to - window.from
  const behind = past?.kind === 'line' ? past.points.map((p) => ({ ...p, t: p.t + span })) : null
  const said = drawing.kind === 'states' ? statesText(series, drawing.totals, wording) : (figureText(series, drawing, wording) ?? '')
  return (
    <>
      <ChartPlot {...plot} drawing={drawing} behind={behind} window={window} ink={ink} inkOf={(state) => inks.get(state) ?? null} language={wording.language} label={`${series.name}: ${said}`} />
      {drawing.kind === 'states' ? (
        <View style={styles.legend}>
          {(series.kind === 'boolean' ? ([['true', drawing.totals.find(([s]) => s === 'true')?.[1] ?? 0]] as const) : drawing.totals).map(([state, ms]) => (
            <View key={state} style={styles.entry}>
              <View style={[styles.dot, { backgroundColor: inks.get(state) ?? (state === 'true' ? ink : colors.surfaceHover) }]} />
              <Text style={[styles.note, { color: colors.foregroundMuted }]}>{`${stateText(series, state, wording)} ${lengthText(ms, wording.t)}`}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </>
  )
}

const styles = StyleSheet.create({
  placeholder: { height: 72 },
  failed: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.lg },
  note: { fontSize: TYPOGRAPHY.size.sm, flexShrink: 1 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: SPACING.xl, rowGap: SPACING.sm },
  entry: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  dot: { width: 8, height: 8, borderRadius: RADIUS.pill },
})
