/** The past of a device: the runs of an appliance and who did what. */
import React from 'react'

import { PageScroll } from '../PageScroll.js'
import { OperationsView } from './OperationsView.js'
import { RunsCard } from './RunsCard.js'

export interface HistoryPageProps {
  readonly deviceId: number
  /** The device works in cycles the hub keeps a record of. */
  readonly runs: boolean
}

export function HistoryPage({ deviceId, runs }: HistoryPageProps): React.JSX.Element {
  return (
    <PageScroll testID="device-history-page">
      {runs ? <RunsCard deviceId={deviceId} /> : null}
      <OperationsView deviceId={deviceId} />
    </PageScroll>
  )
}
