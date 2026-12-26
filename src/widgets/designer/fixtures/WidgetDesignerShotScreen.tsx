// i18n-ok-file: dev-only screen for the widget designer screenshots (planning#1617); sample names, never shown to an operator
import React, { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { KitScreenScroll } from '../../../components/ui/KitScreenScroll.js'
import { ConfirmProvider } from '../../../components/ui/confirm.js'
import { DeviceValueSheet } from '../../../components/device-value-picker/DeviceValueSheet.js'
import { ConnectionContext } from '../../../connection/ConnectionProvider.js'
import { WATCH_DESIGNS_STATUSES } from '../../../watch-probe/watch-designs-state.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING } from '../../../theme/tokens.js'
import { CreateFlow } from '../create/CreateFlow.js'
import { ValueStep } from '../create/ValueStep.js'
import { RangeEndSheet, type EditableEnd } from '../create/RangeEndSheet.js'
import { RANGE_END_REQUIRES } from '../value-fit.js'
import { WatchDesignsRowView } from '../WatchDesignsRow.js'
import { newDraft, withSlot, type WidgetDraft } from '../widget-draft.js'
import { todayReadings } from '../today-ends.js'
import { useTodayExtremes } from '../use-today-extremes.js'
import { describePicked, type PickedDescription } from '../../../components/device-value-picker/device-value-picker-model.js'
import { STATION, STATION_ID, deviceEnd, everyFormat, slotGauge, slotValue, stationGauge, titledList, todayGauge } from './designer-fixtures.js'
import { fixtureConnection } from './fixture-hub.js'

export const DESIGNER_SHOT_VIEWS = ['new', 'devices', 'fixed', 'errors', 'zones', 'stack', 'home', 'home-stack', 'lock', 'end-fixed', 'end-device', 'picker', 'watch-sync', 'today', 'today-ends', 'title', 'copy-list', 'copy-camera', 'full', 'trend-small', 'trend-medium', 'corner-word', 'list-line', 'list-rows', 'list-grid', 'title-grid', 'title-home', 'round', 'round-unit', 'corner', 'rectangle', 'line', 'small', 'medium', 'lock-round', 'lock-rectangle', 'copy'] as const
export type DesignerShotView = (typeof DESIGNER_SHOT_VIEWS)[number]

const noop = (): void => undefined
const fixed = (text: string): EditableEnd => ({ kind: 'fixed', text })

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
      return everyFormat(station, 'home')
    case 'stack':
      return { ...station, variant: 'stack' }
    case 'home-stack':
      return { ...everyFormat(station, 'home'), variant: 'stack' }
    case 'lock':
      return everyFormat(station, 'lock')
    case 'today':
      return todayGauge()
    case 'title':
      return titledList()
    case 'copy-list':
      return titledList()
    case 'full':
      return slotGauge('watch', 'accessoryCircular')
    case 'trend-small':
      return slotValue('home', 'small', 'trend')
    case 'trend-medium':
      return slotValue('home', 'medium', 'trend')
    case 'copy-camera':
      return { ...newDraft('w1', 'home', 'camera'), name: 'Front door', bindings: [{ key: 'main', deviceId: STATION_ID }] }
    case 'corner-word':
      return { ...slotGauge('watch', 'accessoryCorner'), name: 'Pressure', bindings: [{ key: 'main', deviceId: STATION_ID, cap: 'weather-station', path: 'pressure' }], rangeMin: { kind: 'fixed', text: '980' }, rangeMax: { kind: 'fixed', text: '1040' } }
    case 'list-line':
      return withSlot({ ...titledList(1), showUnit: false }, 'watch', 'accessoryInline')
    case 'list-rows':
      return withSlot({ ...titledList(), title: '', showUnit: false }, 'watch', 'accessoryRectangular')
    case 'list-grid':
      return withSlot({ ...titledList(), title: '', variant: 'grid', showUnit: false }, 'watch', 'accessoryRectangular')
    case 'title-grid':
      return { ...titledList(), variant: 'grid' }
    case 'title-home':
      return everyFormat(titledList(), 'home')
    case 'round':
    case 'copy':
      return slotGauge('watch', 'accessoryCircular')
    case 'round-unit':
      return slotValue('watch', 'accessoryCircular', 'number', true)
    case 'corner':
      return slotGauge('watch', 'accessoryCorner')
    case 'rectangle':
      return slotGauge('watch', 'accessoryRectangular')
    case 'line':
      return slotValue('watch', 'accessoryInline')
    case 'small':
      return slotGauge('home', 'small')
    case 'medium':
      return slotValue('home', 'medium', 'area')
    case 'lock-round':
      return slotGauge('lock', 'accessoryCircular')
    case 'lock-rectangle':
      return slotGauge('lock', 'accessoryRectangular')
    default:
      return station
  }
}

function EndSheet({ initial }: { readonly initial: EditableEnd }): React.JSX.Element {
  const [end, setEnd] = useState(initial)
  return <RangeEndSheet visible title="Minimum" end={end} main={STATION.values[0]} suffix="°C" onChange={setEnd} onClose={noop} />
}

/** The Value page of a gauge whose ends are today's. */
function TodayEndsPage(): React.JSX.Element {
  const [draft, setDraft] = useState(todayGauge)
  const answer = useTodayExtremes(draft.bindings[0])
  const today = { answer, readings: todayReadings(answer, STATION.values[0], null) }
  const describe = (): PickedDescription => describePicked({ deviceId: STATION_ID, cap: 'weather-station', path: 'temperature' }, STATION, new Set())
  return (
    <KitScreenScroll contentContainerStyle={styles.states}>
      <ValueStep draft={draft} update={(patch) => setDraft((d) => ({ ...d, ...patch }))} errors={{}} mainOption={STATION.values[0]} shownUnit="°C" hasUnit describe={describe} today={today} leftOut={0} onPicked={noop} onContinue={noop} />
    </KitScreenScroll>
  )
}

/** The "Sync with Apple Watch" row of the widgets page, in every state it can tell. */
function WatchSyncStates(): React.JSX.Element {
  return (
    <KitScreenScroll contentContainerStyle={styles.states}>
      <WatchDesignsRowView last={null} sending={false} onSendAgain={noop} />
      {WATCH_DESIGNS_STATUSES.map((status) => (
        <WatchDesignsRowView key={status} last={{ status, sentAt: Date.UTC(2026, 11, 25, 9, 30) }} sending={status === 'waiting'} onSendAgain={noop} />
      ))}
    </KitScreenScroll>
  )
}

function Content({ view }: { readonly view: DesignerShotView }): React.JSX.Element {
  if (view === 'end-fixed') return <EndSheet initial={fixed('5')} />
  if (view === 'end-device') return <EndSheet initial={deviceEnd(STATION_ID, 'weather-station', 'temperatureMin')} />
  if (view === 'picker') return <DeviceValueSheet kind="value" multiple={false} requires={RANGE_END_REQUIRES} title="Minimum" value={[]} onChange={noop} onClose={noop} />
  if (view === 'today-ends') return <TodayEndsPage />
  if (view === 'watch-sync') return <WatchSyncStates />
  const copy = view === 'copy' || view === 'copy-list' || view === 'copy-camera'
  const existing = view !== 'new' && !copy
  return <CreateFlow initial={view === 'new' ? newDraft('w1') : draftFor(view)} existing={existing} copy={copy} onSave={() => 'saved'} onDelete={noop} onClose={noop} {...(existing && view !== 'full' ? { onDuplicate: noop } : {})} />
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

const styles = StyleSheet.create({
  page: { flex: 1 },
  states: { paddingHorizontal: SCREEN_GUTTER, paddingVertical: SPACING.xl, gap: SPACING.xl },
})
