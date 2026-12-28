/**
 * EnergyDay — the day of an energy system (planning#1422): its totals, its powers, where the energy came from and went to,
 * and the charge of the battery, for today or for a day before it. Today's totals are the system's own; those of a past day
 * come from its recorded counters.
 */
import React, { useMemo, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Button } from '../components/ui/Button.js'
import { FilterChips } from '../components/ui/FilterChips.js'
import { SkeletonBox } from '../components/ui/SkeletonBox.js'
import type { DeviceTone } from '../hero/device-tone.js'
import { useDateLocale } from '../lib/date-locale.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY, type ColorTokens } from '../theme/tokens.js'
import { StepLine } from './Adjustments.js'
import { flowAnswer, type Flow, type FlowSide } from './energy-day.js'
import { linkedPumpOf, pastDayGroups } from './energy-view.js'
import { ChartCard, ReadCard } from './history/charts/ChartCard.js'
import { midnight, windowOf, type TimeWindow } from './history/charts/chart-window.js'
import type { Series } from './history/charts/series.js'
import { useChartRead, useSeriesList, type ChartRead } from './history/charts/use-charts.js'
import type { KindGroup } from './kind-view.js'
import type { StatusAnswer } from './kind-status.js'
import { KindGroups } from './KindGroups.js'
import { recordedAs, recordedSince, useEnergyDay } from './use-energy-day.js'

const POWERS = [
  { field: 'solar.powerW', name: 'solar' },
  { field: 'house.powerW', name: 'house' },
  { field: 'grid.powerW', name: 'grid' },
  { field: 'storage.powerW', name: 'battery' },
  { field: 'heatPump.powerW', name: 'heatPump' },
] as const
const CHARGE_FIELD = 'storage.stateOfChargePct'
const FLOW_INKS: Readonly<Record<Flow, keyof Pick<ColorTokens, 'info' | 'success' | 'warning' | 'foregroundSubtle'>>> = { fromGrid: 'info', toGrid: 'success', fromBattery: 'warning', toBattery: 'foregroundSubtle' }
const FLOW_WORDS: Readonly<Record<Flow, string>> = { fromGrid: 'flowFromGrid', toGrid: 'flowToGrid', fromBattery: 'flowFromBattery', toBattery: 'flowToBattery' }
const isFlow = (state: string): state is Flow => Object.prototype.hasOwnProperty.call(FLOW_WORDS, state)

interface DayProps {
  readonly deviceId: number
  readonly now: number
  readonly tone: DeviceTone
}

/** The local day so many days ago; today's goes on in steps, not with the clock. */
function useDayWindow(now: number, back: number): TimeWindow {
  const day = midnight(now, -back)
  const { from, to } = windowOf('custom', now, { first: day, last: day })
  return useMemo(() => ({ from, to }), [from, to])
}

export interface EnergyDayProps extends DayProps {
  readonly answer: StatusAnswer
  /** The totals of today. */
  readonly today: readonly KindGroup[]
}

export function EnergyDay({ deviceId, now, tone, answer, today }: EnergyDayProps): React.JSX.Element {
  const { t, i18n } = useTranslation()
  const { colors } = useTheme()
  const language = useDateLocale()
  const [back, setBack] = useState(0)
  const list = useSeriesList(deviceId, language)
  const series = list.status === 'ok' ? list.series : []
  const window = useDayWindow(now, back)
  const past = useEnergyDay({ deviceId, pumpId: linkedPumpOf(answer)?.deviceId ?? null, series, status: answer.status['energy-system'], window: back > 0 && list.status === 'ok' ? window : null })
  const groups = back === 0 ? today : past.status === 'ok' && past.day.reading !== null ? pastDayGroups(past.day.reading, past.day.pump, answer, { word: (key) => t(key), language: i18n.language }) : []
  const since = recordedSince(series)
  const oldest = since !== null && window.from <= midnight(since)
  const quiet = [styles.note, { color: colors.foregroundMuted }]
  return (
    <>
      {list.status === 'error' ? <Failed text={t('v2.devicePage.charts.unreadable')} onRetry={list.retry} id="device-page-energy-list" /> : null}
      {/* A person who may not read its past, and a system that records none, have today only. */}
      {series.length === 0 ? null : (
        <StepLine
          id="energy-day"
          label={t('v2.devicePage.energy.day')}
          text={back === 0 ? t('v2.devicePage.energy.today') : new Date(window.from).toLocaleDateString(language, { weekday: 'short', day: 'numeric', month: 'short' })}
          names={{ down: t('v2.theater.prevDay'), up: t('v2.theater.nextDay') }}
          down={oldest ? null : back + 1}
          up={back === 0 ? null : back - 1}
          busy={false}
          disabled={false}
          onStep={setBack}
        />
      )}
      {back > 0 && past.status === 'pending' ? <SkeletonBox style={styles.placeholder} /> : null}
      {back > 0 && past.status === 'error' ? <Failed text={t('v2.devicePage.energy.dayFailed')} onRetry={past.retry} id="device-page-energy-day" /> : null}
      {back > 0 && past.status === 'ok' && past.day.reading === null ? (
        <Text style={quiet} testID="device-page-energy-day-empty">
          {t('v2.devicePage.energy.dayEmpty')}
        </Text>
      ) : null}
      <KindGroups groups={groups} now={now} />
      <DayCharts deviceId={deviceId} now={now} tone={tone} series={series} window={window} day={back === 0 ? 'today' : 'past'} />
    </>
  )
}

function Failed({ id, text, onRetry }: { readonly id: string; readonly text: string; readonly onRetry: () => void }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <View style={styles.failed} testID={`${id}-failed`}>
      <Text accessibilityRole="alert" style={[styles.note, { color: colors.danger }]}>
        {text}
      </Text>
      <Button kind="neutral" label={t('common.retry')} onPress={onRetry} testID={`${id}-retry`} />
    </View>
  )
}

interface ChartsProps extends DayProps {
  readonly series: readonly Series[]
  readonly window: TimeWindow
  readonly day: 'today' | 'past'
}

/** In the app's words: the hub names these series in English only. */
function DayCharts({ series, ...rest }: ChartsProps): React.JSX.Element {
  const { t } = useTranslation()
  const [chosen, setChosen] = useState<string | null>(null)
  const named = (field: string, name: string): readonly Series[] => {
    const own = recordedAs(series, field)
    return own === undefined ? [] : [{ ...own, name: t(`v2.devicePage.energy.${name}`) }]
  }
  const powers = POWERS.flatMap(({ field, name }) => named(field, name))
  const power = powers.find(({ id }) => id === chosen) ?? powers[0]
  const [grid] = named('grid.powerW', 'flowGrid')
  const [storage] = named('storage.powerW', 'flowStorage')
  const [charge] = named(CHARGE_FIELD, 'charge')
  return (
    <>
      {powers.length < 2 || power === undefined ? null : <FilterChips mode="single" wrap options={powers.map(({ id, name }) => ({ id, label: name }))} selected={[power.id]} onChange={([id]) => setChosen(id ?? power.id)} testID="device-page-energy-powers" />}
      {power === undefined ? null : <ChartCard key={power.id} {...rest} series={power} compare={false} testID="device-page-energy-power" />}
      {grid === undefined ? null : <FlowCard {...rest} series={grid} side="grid" />}
      {storage === undefined ? null : <FlowCard {...rest} series={storage} side="storage" />}
      {charge === undefined ? null : <ChartCard {...rest} series={charge} compare={false} testID="device-page-energy-charge" />}
    </>
  )
}

/** When the grid or the battery gave, and when it took. */
function FlowCard({ deviceId, series, side, window, now, tone }: DayProps & { readonly series: Series; readonly side: FlowSide; readonly window: TimeWindow }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const power = useChartRead(deviceId, series, window, false)
  const read = useMemo((): ChartRead => (power.status === 'ok' ? { status: 'ok', answer: flowAnswer(power.answer, side) } : power), [power, side])
  const states = useMemo((): Series => ({ ...series, kind: 'enum', unit: null }), [series])
  const known = power.status === 'ok' && [power.answer.before?.value ?? null, ...power.answer.points.map((p) => p.mean)].some((watts) => watts !== null)
  return (
    <ReadCard
      series={states}
      read={read}
      window={window}
      now={now}
      tone={tone}
      stateName={(state) => (isFlow(state) ? t(`v2.devicePage.energy.${FLOW_WORDS[state]}`) : state)}
      stateInk={(state) => (isFlow(state) ? colors[FLOW_INKS[state]] : colors.foregroundSubtle)}
      // Read all day and never over the threshold is not the same as not recorded.
      emptyText={known ? t('v2.devicePage.energy.noFlow') : undefined}
      testID={`device-page-energy-flow-${side}`}
    />
  )
}

const styles = StyleSheet.create({
  placeholder: { height: 180, borderRadius: RADIUS.xl },
  failed: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.lg },
  note: { fontSize: TYPOGRAPHY.size.sm, flexShrink: 1 },
})
