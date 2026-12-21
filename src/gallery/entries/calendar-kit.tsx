// i18n-ok-file: sample fixture text of the design gallery (planning#1284); never shown to an operator
import React, { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { ActionSheet } from '../../components/ui/ActionSheet.js'
import { Button } from '../../components/ui/Button.js'
import { MultiSelectSheet } from '../../components/ui/MultiSelectSheet.js'
import { RemovableChipList } from '../../components/ui/RemovableChipList.js'
import { SwatchGrid } from '../../components/ui/SwatchGrid.js'
import { TimeGrid } from '../../components/ui/TimeGrid.js'
import { WeekdayChips } from '../../components/ui/WeekdayChips.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING } from '../../theme/tokens.js'
import { galleryId, galleryName } from '../gallery-naming.js'
import { useGalleryOpen } from '../gallery-open.js'
import type { GalleryEntry } from '../gallery-types.js'

const noop = (): void => undefined
const UI = 'src/components/ui/'
const id = (component: string, variant: string, state: string): string => galleryId(galleryName(component, variant, state))

function SheetTrigger({ blockId, children }: { readonly blockId: string; readonly children: (open: boolean, setOpen: (next: boolean) => void) => React.ReactNode }): React.JSX.Element {
  const requested = useGalleryOpen()
  const [open, setOpen] = useState(requested === blockId)
  return (
    <View style={styles.stack}>
      <Button label="Open" kind="secondary" onPress={() => setOpen(true)} />
      {children(open, setOpen)}
    </View>
  )
}

function Chips(): React.JSX.Element {
  const [chips, setChips] = useState([{ id: 'a', label: '1 day before' }, { id: 'b', label: '1 hour before' }])
  return <RemovableChipList chips={chips} onRemove={(removed) => setChips(chips.filter((c) => c.id !== removed))} removeLabel={(c) => `Remove ${c.label}`} />
}

function Weekdays(): React.JSX.Element {
  const [days, setDays] = useState<readonly number[]>([1])
  return <WeekdayChips selected={days} onChange={setDays} min={1} />
}

function Swatches(): React.JSX.Element {
  const { colors } = useTheme()
  const [on, setOn] = useState<'info' | 'success' | 'warning' | 'danger'>('info')
  return (
    <SwatchGrid
      selected={on}
      onSelect={setOn}
      swatches={[
        { id: 'info', color: colors.info, label: 'Blue' },
        { id: 'success', color: colors.success, label: 'Green' },
        { id: 'warning', color: colors.warning, label: 'Yellow' },
        { id: 'danger', color: colors.danger, label: 'Red' },
      ]}
    />
  )
}

function Grid(): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={styles.grid}>
      <TimeGrid
        hourLabel={(h) => `${String(h).padStart(2, '0')}:00`}
        allDayLabel="All day"
        now={{ column: 0, minutes: 14 * 60 + 20 }}
        onBlockPress={noop}
        columns={[
          {
            key: 'day',
            strip: [{ id: 's', title: 'Paper collection', detail: 'Waste collection', color: colors.warning }],
            blocks: [
              { id: 'a', startMin: 9 * 60, endMin: 10 * 60, column: 0, columns: 2, title: 'Meeting', detail: '09:00 - 10:00 · Work', color: colors.info },
              { id: 'b', startMin: 9 * 60 + 30, endMin: 11 * 60, column: 1, columns: 2, title: 'Dentist', detail: '09:30 - 11:00 · Personal', color: colors.primary },
              { id: 'c', startMin: 16 * 60, endMin: 18 * 60, column: 0, columns: 1, title: 'Gym', detail: '16:00 - 18:00 · Home', color: colors.success },
            ],
          },
        ]}
      />
    </View>
  )
}

function ActionFixture({ blockId }: { readonly blockId: string }): React.JSX.Element {
  return (
    <SheetTrigger blockId={blockId}>
      {(open, setOpen) => (
        <ActionSheet
          visible={open}
          title="Save changes to a repeating event"
          onClose={() => setOpen(false)}
          actions={[
            { id: 'one', label: 'This event', description: 'Only Tue, Dec 22', onPress: () => setOpen(false) },
            { id: 'all', label: 'All events', description: 'Every event in the series', onPress: () => setOpen(false) },
            { id: 'del', label: 'Delete', description: 'Removes the series', tone: 'danger', onPress: () => setOpen(false) },
          ]}
        />
      )}
    </SheetTrigger>
  )
}

function MultiFixture({ blockId }: { readonly blockId: string }): React.JSX.Element {
  return (
    <SheetTrigger blockId={blockId}>
      {(open, setOpen) => (
        <MultiSelectSheet
          visible={open}
          title="Reminders"
          selected={['day']}
          options={[{ id: 'start', label: 'At the start' }, { id: 'hour', label: '1 hour before' }, { id: 'day', label: '1 day before', description: 'At the same time of day' }]}
          onDone={() => setOpen(false)}
          onClose={() => setOpen(false)}
        />
      )}
    </SheetTrigger>
  )
}

export const CALENDAR_KIT_ACTION_ENTRIES: readonly GalleryEntry[] = [
  { file: `${UI}RemovableChipList.tsx`, component: 'RemovableChipList', variant: 'chips', state: 'default', render: () => <Chips /> },
  { file: `${UI}WeekdayChips.tsx`, component: 'WeekdayChips', variant: 'min-one', state: 'default', render: () => <Weekdays /> },
  { file: `${UI}SwatchGrid.tsx`, component: 'SwatchGrid', variant: 'tokens', state: 'default', render: () => <Swatches /> },
]

export const CALENDAR_KIT_DATA_ENTRIES: readonly GalleryEntry[] = [
  { file: `${UI}TimeGrid.tsx`, component: 'TimeGrid', variant: 'day', state: 'default', render: () => <Grid /> },
]

export const CALENDAR_KIT_SHEET_ENTRIES: readonly GalleryEntry[] = [
  { file: `${UI}ActionSheet.tsx`, component: 'ActionSheet', variant: 'described', state: 'closed', render: () => <ActionFixture blockId={id('ActionSheet', 'described', 'closed')} /> },
  { file: `${UI}MultiSelectSheet.tsx`, component: 'MultiSelectSheet', variant: 'checks', state: 'closed', render: () => <MultiFixture blockId={id('MultiSelectSheet', 'checks', 'closed')} /> },
]

const styles = StyleSheet.create({
  stack: { gap: SPACING.md, alignItems: 'flex-start' },
  grid: { height: 360, alignSelf: 'stretch' },
})
