// i18n-ok-file: sample fixture text of the design gallery (planning#1208); never shown to an operator
import React, { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Camera } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { Button } from '../../components/ui/Button.js'
import { FormSheet } from '../../components/ui/FormSheet.js'
import { PickerSheet, PickerSheetButton } from '../../components/ui/PickerSheet.js'
import { Row } from '../../components/ui/Row.js'
import { Selector } from '../../components/ui/selector/index.js'
import { DevicePickerSheet } from '../../components/notifications/DevicePickerSheet.js'
import type { PickerItem } from '../../components/notifications/device-picker-model.js'
import { SheetHeader } from '../../components/ui/SheetHeader.js'
import { SheetModal } from '../../components/ui/SheetModal.js'
import { galleryId, galleryName } from '../gallery-naming.js'
import { useGalleryOpen } from '../gallery-open.js'
import type { GalleryEntry } from '../gallery-types.js'

const noop = (): void => undefined
const UI = 'src/components/ui/'

/** A sheet sits over the page, so its block holds a trigger; `?open=<block id>` opens it on mount, for a capture. */
function Openable({ blockId, label, children }: {
  readonly blockId: string
  readonly label: string
  readonly children: (open: boolean, setOpen: (next: boolean) => void) => React.ReactNode
}): React.JSX.Element {
  const requested = useGalleryOpen()
  const [open, setOpen] = useState(requested === blockId)
  return (
    <View style={styles.stack}>
      <Button label={label} kind="secondary" onPress={() => setOpen(true)} />
      {children(open, setOpen)}
    </View>
  )
}

function BodyText({ children }: { readonly children: string }): React.JSX.Element {
  const { colors } = useTheme()
  return <Text style={[styles.body, { color: colors.foregroundMuted }]}>{children}</Text>
}

function SheetFixture({ blockId, centered }: { readonly blockId: string; readonly centered: boolean }): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <Openable blockId={blockId} label="Open">
      {(open, setOpen) => (
        <SheetModal visible={open} onClose={() => setOpen(false)} centered={centered} sheetStyle={{ backgroundColor: colors.backgroundElevated, padding: SPACING.xl, gap: SPACING.lg }}>
          <SheetHeader title="Camera options" icon={Camera} onClose={() => setOpen(false)} />
          <BodyText>Choose what the front door camera shows.</BodyText>
          <Button label="Done" onPress={() => setOpen(false)} />
        </SheetModal>
      )}
    </Openable>
  )
}

function PickerFixture({ blockId, searchable }: { readonly blockId: string; readonly searchable: boolean }): React.JSX.Element {
  const [query, setQuery] = useState('')
  return (
    <Openable blockId={blockId} label="Open">
      {(open, setOpen) =>
        open ? (
          <PickerSheet
            title="Choose a camera"
            subtitle="3 cameras"
            onClose={() => setOpen(false)}
            headerRight={<PickerSheetButton label="Done" primary onPress={() => setOpen(false)}>Done</PickerSheetButton>}
            search={searchable ? { value: query, onChange: setQuery, placeholder: 'Search cameras' } : undefined}
          >
            <Row label="Front door" icon={Camera} selected onPress={noop} />
            <Row label="Garage" icon={Camera} onPress={noop} />
            <Row label="Garden" icon={Camera} onPress={noop} last />
          </PickerSheet>
        ) : null
      }
    </Openable>
  )
}

const OPTIONS = [
  { value: 'front', label: 'Front door', detail: 'Hub' },
  { value: 'garage', label: 'Garage' },
  { value: 'garden', label: 'Garden', disabled: true },
]

/** A trigger keeps its own width: a stage would stretch the chip across the page. */
function Hug({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
  return <View style={styles.hug}>{children}</View>
}

function SelectorFixture({ blockId, kind }: { readonly blockId: string; readonly kind: 'single' | 'multi' | 'menu' }): React.JSX.Element {
  const requested = useGalleryOpen()
  const [open, setOpen] = useState(requested === blockId)
  if (kind === 'single') return <Hug><Selector kind="single" label="Camera" options={OPTIONS} value="front" onChange={noop} open={open} onOpenChange={setOpen} /></Hug>
  if (kind === 'multi') return <Hug><Selector kind="multi" label="Cameras" options={OPTIONS} value={['front', 'garage']} emptyMeans="all" onChange={noop} open={open} onOpenChange={setOpen} /></Hug>
  return <Hug><Selector kind="menu" label="Actions" options={OPTIONS} onAction={noop} open={open} onOpenChange={setOpen} /></Hug>
}

function FormFixture({ blockId }: { readonly blockId: string }): React.JSX.Element {
  const [values, setValues] = useState<Record<string, string>>({ name: '', url: 'hub.local' })
  return (
    <Openable blockId={blockId} label="Open">
      {(open, setOpen) => (
        <FormSheet
          visible={open}
          title="Add integration"
          fields={[{ id: 'name', label: 'Name', required: true }, { id: 'url', label: 'Address', help: 'Host or URL' }]}
          values={values}
          onChange={(id, v) => setValues((p) => ({ ...p, [id]: v }))}
          onSubmit={() => setOpen(false)}
          onCancel={() => setOpen(false)}
        />
      )}
    </Openable>
  )
}

const PICKER_ROOMS = ['Kitchen', 'Living room', 'Garage', 'Garden', 'Hallway'] as const
const PICKER_TYPES = ['Camera', 'Motion sensor', 'Light', 'Door sensor', 'Thermometer', 'Smart plug'] as const
const PICKER_DEVICES: readonly PickerItem<number>[] = Array.from({ length: 40 }, (_, i) => {
  const type = PICKER_TYPES[i % PICKER_TYPES.length]
  const room = PICKER_ROOMS[(i * 3 + Math.floor(i / 6)) % PICKER_ROOMS.length]
  return { id: i + 1, name: `${room} ${type.toLowerCase()} ${Math.floor(i / PICKER_TYPES.length) + 1}`, type, location: room }
})

function DevicePickerFixture({ blockId }: { readonly blockId: string }): React.JSX.Element {
  const [value, setValue] = useState<number[]>([1, 4, 9, 14, 22])
  return (
    <Openable blockId={blockId} label="Open">
      {(open, setOpen) =>
        open ? (
          <DevicePickerSheet title="Choose devices" devices={PICKER_DEVICES} state="answered" value={value} onChange={setValue} onClose={() => setOpen(false)} />
        ) : null
      }
    </Openable>
  )
}

const id = (component: string, variant: string, state: string): string => galleryId(galleryName(component, variant, state))

export const SHEET_ENTRIES: readonly GalleryEntry[] = [
  { file: `${UI}SheetModal.tsx`, component: 'SheetModal', variant: 'sheet', state: 'closed', render: () => <SheetFixture blockId={id('SheetModal', 'sheet', 'closed')} centered={false} /> },
  { file: `${UI}SheetModal.tsx`, component: 'SheetModal', variant: 'centered', state: 'closed', render: () => <SheetFixture blockId={id('SheetModal', 'centered', 'closed')} centered /> },
  { file: `${UI}SheetHeader.tsx`, component: 'SheetHeader', variant: 'icon-close', state: 'default', render: () => <SheetHeader title="Camera options" icon={Camera} onClose={noop} /> },
  { file: `${UI}SheetHeader.tsx`, component: 'SheetHeader', variant: 'title-only', state: 'default', render: () => <SheetHeader title="Camera options" /> },
  { file: `${UI}PickerSheet.tsx`, component: 'PickerSheet', variant: 'list', state: 'closed', render: () => <PickerFixture blockId={id('PickerSheet', 'list', 'closed')} searchable={false} /> },
  { file: `${UI}PickerSheet.tsx`, component: 'PickerSheet', variant: 'searchable-list', state: 'closed', render: () => <PickerFixture blockId={id('PickerSheet', 'searchable-list', 'closed')} searchable /> },
  { file: `${UI}selector/Selector.tsx`, component: 'Selector', variant: 'single', state: 'closed', render: () => <SelectorFixture blockId={id('Selector', 'single', 'closed')} kind="single" /> },
  { file: `${UI}selector/Selector.tsx`, component: 'Selector', variant: 'multi', state: 'closed', render: () => <SelectorFixture blockId={id('Selector', 'multi', 'closed')} kind="multi" /> },
  { file: `${UI}selector/Selector.tsx`, component: 'Selector', variant: 'menu', state: 'closed', render: () => <SelectorFixture blockId={id('Selector', 'menu', 'closed')} kind="menu" /> },
  { file: 'src/components/notifications/DevicePickerSheet.tsx', component: 'DevicePickerSheet', variant: 'multi', state: 'closed', render: () => <DevicePickerFixture blockId={id('DevicePickerSheet', 'multi', 'closed')} /> },
  { file: `${UI}FormSheet.tsx`, component: 'FormSheet', variant: 'fields', state: 'closed', render: () => <FormFixture blockId={id('FormSheet', 'fields', 'closed')} /> },
]

const styles = StyleSheet.create({
  hug: { alignSelf: 'flex-start' },
  stack: { gap: SPACING.md, alignItems: 'flex-start' },
  body: { fontSize: TYPOGRAPHY.size.md },
})
