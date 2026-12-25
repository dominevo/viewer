/** The recorded values of a device: the period, which values, the period before, a card for each. */
import React, { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { DateTimePickerSheet } from '../../../components/ui/DateTimePicker.js'
import { EmptyState } from '../../../components/ui/EmptyState.js'
import { FilterChips } from '../../../components/ui/FilterChips.js'
import { MultiSelectSheet } from '../../../components/ui/MultiSelectSheet.js'
import { Row } from '../../../components/ui/Row.js'
import { Section } from '../../../components/ui/Section.js'
import { SkeletonBox } from '../../../components/ui/SkeletonBox.js'
import type { DeviceTone } from '../../../hero/device-tone.js'
import { useDateLocale } from '../../../lib/date-locale.js'
import { Calendar, ChartLine, GitCompare, Lock, TriangleAlert } from '../../../lib/icons.js'
import { RADIUS } from '../../../theme/tokens.js'
import { useClock } from '../../age.js'
import { ChartCard } from './ChartCard.js'
import { lastDays, windowOf, withDay, type DayRange, type Period } from './chart-window.js'
import type { Series } from './series.js'
import type { SeriesList } from './use-charts.js'

/** Drawn before the person has chosen: a device may record dozens. */
const SHOWN_AT_FIRST = 6
const CUSTOM_DAYS = 3
const PERIOD_KEYS = {
  day: 'v2.devicePage.charts.period.day',
  week: 'v2.devicePage.charts.period.week',
  month: 'v2.devicePage.charts.period.month',
  custom: 'v2.devicePage.charts.period.custom',
} as const satisfies Record<Period, string>
const PERIODS: readonly Period[] = ['day', 'week', 'month', 'custom']

export interface ChartsViewProps {
  readonly deviceId: number
  readonly tone: DeviceTone
  readonly list: SeriesList
}

export function ChartsView({ deviceId, tone, list }: ChartsViewProps): React.JSX.Element {
  const { t } = useTranslation()
  if (list.status === 'pending') return <SkeletonBox style={{ height: 180, borderRadius: RADIUS.xl }} />
  if (list.status === 'refused') return <EmptyState fill={false} icon={Lock} title={t('v2.devicePage.charts.refused.title')} body={t('v2.devicePage.charts.refused.body')} testID="device-charts-refused" />
  if (list.status === 'error') {
    return <EmptyState fill={false} tone="danger" icon={TriangleAlert} title={t('v2.devicePage.charts.unreadable')} action={{ label: t('common.retry'), onPress: list.retry, testID: 'device-charts-retry' }} testID="device-charts-error" />
  }
  if (list.series.length === 0) return <EmptyState fill={false} icon={ChartLine} title={t('v2.devicePage.charts.empty')} testID="device-charts-empty" />
  return <Charts deviceId={deviceId} tone={tone} series={list.series} />
}

function Charts({ deviceId, tone, series }: { readonly deviceId: number; readonly tone: DeviceTone; readonly series: readonly Series[] }): React.JSX.Element {
  const { t } = useTranslation()
  const language = useDateLocale()
  const now = useClock()
  const [period, setPeriod] = useState<Period>('day')
  const [range, setRange] = useState<DayRange>(() => lastDays(now, CUSTOM_DAYS))
  const [picking, setPicking] = useState<'first' | 'last' | null>(null)
  const [chosen, setChosen] = useState<readonly string[] | null>(null)
  const [choosing, setChoosing] = useState(false)
  const [compare, setCompare] = useState(false)

  const shown = chosen === null ? series.slice(0, SHOWN_AT_FIRST) : series.filter((s) => chosen.includes(s.id))
  const { from, to } = windowOf(period, now, range)
  const window = useMemo(() => ({ from, to }), [from, to])
  const dayText = (at: number): string => new Date(at).toLocaleDateString(language, { day: 'numeric', month: 'short' })

  return (
    <>
      <FilterChips
        mode="single"
        options={PERIODS.map((id) => ({ id, label: t(PERIOD_KEYS[id]) }))}
        selected={[period]}
        onChange={([id]) => setPeriod(PERIODS.find((p) => p === id) ?? 'day')}
        testID="device-charts-period"
      />
      <Section sunken>
        {period === 'custom' ? <Row icon={Calendar} label={t('v2.devicePage.charts.from')} value={dayText(range.first)} onPress={() => setPicking('first')} testID="device-charts-from" /> : null}
        {period === 'custom' ? <Row icon={Calendar} label={t('v2.devicePage.charts.to')} value={dayText(range.last)} onPress={() => setPicking('last')} testID="device-charts-to" /> : null}
        <Row icon={ChartLine} label={t('v2.devicePage.charts.shown')} value={t('v2.devicePage.charts.shownCount', { shown: shown.length, total: series.length })} onPress={() => setChoosing(true)} testID="device-charts-shown" />
        <Row icon={GitCompare} label={t('v2.devicePage.charts.compare')} value={t(compare ? 'v2.devicePage.charts.yes' : 'v2.devicePage.charts.no')} onPress={() => setCompare(!compare)} last testID="device-charts-compare" />
      </Section>
      {shown.map((s) => (
        <ChartCard key={s.id} deviceId={deviceId} series={s} compare={compare} window={window} now={now} tone={tone} />
      ))}
      <MultiSelectSheet visible={choosing} title={t('v2.devicePage.charts.shown')} options={series.map((s) => ({ id: s.id, label: s.name }))} selected={shown.map((s) => s.id)} onDone={(ids) => { setChosen(ids); setChoosing(false) }} onClose={() => setChoosing(false)} testID="device-charts-values" />
      {picking === null ? null : (
        <DateTimePickerSheet
          visible
          mode="date"
          title={t(picking === 'first' ? 'v2.devicePage.charts.from' : 'v2.devicePage.charts.to')}
          dayMs={range[picking]}
          referenceMs={range[picking]}
          nowMs={now}
          footageDays={null}
          onCommit={(day) => { if (day !== null) setRange(withDay(range, picking, day)); setPicking(null) }}
          onClose={() => setPicking(null)}
        />
      )}
    </>
  )
}
