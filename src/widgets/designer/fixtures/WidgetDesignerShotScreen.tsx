// i18n-ok-file: dev-only screen for the widget designer screenshots (planning#1617); sample names, never shown to an operator
import React, { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { ConfirmProvider } from '../../../components/ui/confirm.js'
import { DeviceValueSheet } from '../../../components/device-value-picker/DeviceValueSheet.js'
import { ConnectionContext } from '../../../connection/ConnectionProvider.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { CreateFlow } from '../create/CreateFlow.js'
import { RangeEndSheet } from '../create/RangeEndSheet.js'
import { RANGE_END_REQUIRES } from '../value-fit.js'
import { newDraft, type DraftRangeEnd, type WidgetDraft } from '../widget-draft.js'
import { STATION, deviceEnd, stationGauge } from './designer-fixtures.js'
import { fixtureConnection } from './fixture-hub.js'

export const DESIGNER_SHOT_VIEWS = ['new', 'devices', 'fixed', 'errors', 'zones', 'stack', 'home', 'home-stack', 'lock', 'end-fixed', 'end-device', 'picker'] as const
export type DesignerShotView = (typeof DESIGNER_SHOT_VIEWS)[number]

const noop = (): void => undefined
const fixed = (text: string): DraftRangeEnd => ({ kind: 'fixed', text })

function draftFor(view: DesignerShotView): WidgetDraft {
  const station = stationGauge()
  switch (view) {
    case 'fixed':
      return { ...station, rangeMin: fixed('-10'), rangeMax: fixed('40') }
    case 'errors':
      return { ...station, name: '', variant: 'zones', rangeMin: fixed('abc'), rangeMax: { kind: 'device', binding: null }, zones: [fixed(''), fixed('x')] }
    case 'zones':
      return { ...station, variant: 'zones', zones: [fixed('10'), deviceEnd(99, 'numeric-sensor', 'value')] }
    case 'home':
      return { ...station, place: 'home' }
    case 'stack':
      return { ...station, variant: 'stack' }
    case 'home-stack':
      return { ...station, place: 'home', variant: 'stack' }
    case 'lock':
      return { ...station, place: 'lock' }
    default:
      return station
  }
}

function EndSheet({ initial }: { readonly initial: DraftRangeEnd }): React.JSX.Element {
  const [end, setEnd] = useState(initial)
  return <RangeEndSheet visible title="Minimum" end={end} main={STATION.values[0]} suffix="°C" onChange={setEnd} onClose={noop} />
}

function Content({ view }: { readonly view: DesignerShotView }): React.JSX.Element {
  if (view === 'end-fixed') return <EndSheet initial={fixed('5')} />
  if (view === 'end-device') return <EndSheet initial={stationGauge().rangeMin} />
  if (view === 'picker') return <DeviceValueSheet kind="value" multiple={false} requires={RANGE_END_REQUIRES} title="Minimum" value={[]} onChange={noop} onClose={noop} />
  const existing = view !== 'new'
  return <CreateFlow initial={existing ? draftFor(view) : newDraft('w1')} existing={existing} onSave={() => 'saved'} onDelete={noop} onClose={noop} />
}

/** The real create flow, range sheet and device picker over a fixture hub. Opened only through `app/dev/widget-designer.tsx`. */
export function WidgetDesignerShotScreen({ view }: { readonly view: DesignerShotView }): React.JSX.Element {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  const [connection] = useState(fixtureConnection)
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <QueryClientProvider client={queryClient}>
      <ConnectionContext.Provider value={connection}>
        <ConfirmProvider>
          <View style={[styles.page, { backgroundColor: colors.background, paddingTop: insets.top }]}>
            <Content key={view} view={view} />
          </View>
        </ConfirmProvider>
      </ConnectionContext.Provider>
    </QueryClientProvider>
  )
}

const styles = StyleSheet.create({ page: { flex: 1 } })
