/** The last 24 hours of what a device is about, on its own page. Nothing where nothing is recorded or may be read: the history page says why. */
import React, { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import type { DeviceTone } from '../../../hero/device-tone.js'
import { useDateLocale } from '../../../lib/date-locale.js'
import { ChartCard } from './ChartCard.js'
import { lastDays, windowOf } from './chart-window.js'
import { mainSeries } from './series.js'
import { useSeriesList } from './use-charts.js'

export function DayChartCard({ deviceId, tone, now }: { readonly deviceId: number; readonly tone: DeviceTone; readonly now: number }): React.JSX.Element | null {
  const { t } = useTranslation()
  const list = useSeriesList(deviceId, useDateLocale())
  const main = list.status === 'ok' ? mainSeries(list.series) : null
  const { from, to } = windowOf('day', now, lastDays(now, 1))
  const window = useMemo(() => ({ from, to }), [from, to])
  if (main === null) return null
  return <ChartCard deviceId={deviceId} series={main} compare={false} window={window} now={now} tone={tone} title={t('v2.devicePage.charts.lastDay', { name: main.name })} testID="device-page-day" />
}
