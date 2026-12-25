/** The past of a device in two halves: its values over time, and who did what (with the runs of an appliance). */
import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { SegmentedControl } from '../../components/ui/SegmentedControl.js'
import type { DeviceTone } from '../../hero/device-tone.js'
import { useDateLocale } from '../../lib/date-locale.js'
import { useTheme } from '../../theme/theme-provider.js'
import { PageScroll } from '../PageScroll.js'
import { ChartsView } from './charts/ChartsView.js'
import { useSeriesList } from './charts/use-charts.js'
import { OperationsView } from './OperationsView.js'
import { RunsCard } from './RunsCard.js'

type Half = 'charts' | 'operations'

export interface HistoryPageProps {
  readonly deviceId: number
  readonly tone: DeviceTone
  /** The device works in cycles the hub keeps a record of. */
  readonly runs: boolean
}

export function HistoryPage({ deviceId, tone, runs }: HistoryPageProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const list = useSeriesList(deviceId, useDateLocale())
  const [asked, setAsked] = useState<Half | null>(null)
  // Whoever may not read the values starts from what they can read; the other half says why.
  const half = asked ?? (list.status === 'refused' ? 'operations' : 'charts')
  return (
    <PageScroll testID="device-history-page">
      <SegmentedControl<Half>
        options={[
          { value: 'charts', label: t('v2.devicePage.charts.title') },
          { value: 'operations', label: t('v2.devicePage.history.operations') },
        ]}
        value={half}
        onChange={setAsked}
        paint={{ fill: colors.background, ink: colors.foreground }}
        label={t('v2.devicePage.history.title')}
        testID="device-history-half"
      />
      {half === 'charts' ? <ChartsView deviceId={deviceId} tone={tone} list={list} /> : null}
      {half === 'operations' && runs ? <RunsCard deviceId={deviceId} /> : null}
      {half === 'operations' ? <OperationsView deviceId={deviceId} /> : null}
    </PageScroll>
  )
}
