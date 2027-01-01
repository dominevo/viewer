// i18n-ok-file: sample fixture text of the design gallery (planning#1208); never shown to an operator
import React from 'react'
import { StyleSheet } from 'react-native'
import { Bell, Camera, Download, Settings, Star, Trash2, Wifi } from '../../lib/icons.js'
import { RADIUS, SPACING } from '../../theme/tokens.js'
import { CheckboxRow } from '../../components/ui/CheckboxRow.js'
import { DataListRow } from '../../components/ui/DataListRow.js'
import { EmptyState } from '../../components/ui/EmptyState.js'
import { GlassPanel } from '../../components/ui/GlassPanel.js'
import { KeyValueCard } from '../../components/ui/KeyValueCard.js'
import { LibraryTile } from '../../components/ui/LibraryTile.js'
import { Badge } from '../../components/ui/Badge.js'
import { ReorderList } from '../../components/ui/ReorderList.js'
import { EditGrid } from '../../components/ui/EditGrid.js'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { SectionLabel } from '../../components/ui/SectionLabel.js'
import { SegmentBlock } from '../../components/ui/SegmentBlock.js'
import { SelectRow } from '../../components/ui/SelectRow.js'
import { SkeletonBox } from '../../components/ui/SkeletonBox.js'
import { StepperRow } from '../../components/ui/StepperRow.js'
import { TickBox } from '../../components/ui/TickBox.js'
import { ToggleRow } from '../../components/ui/ToggleRow.js'
import type { GalleryEntry } from '../gallery-types.js'

const noop = (): void => undefined
const F = 'src/components/ui/'

const settings: readonly GalleryEntry[] = [
  { file: `${F}Section.tsx`, component: 'Section', variant: 'titled', state: 'default', render: () => (
    <Section title="Notifications">
      <Row label="Quiet hours" value="22:00 - 07:00" icon={Bell} onPress={noop} />
      <Row label="Sound" value="Chime" last />
    </Section>
  ) },
  { file: `${F}Section.tsx`, component: 'Section', variant: 'collapsible', state: 'collapsed', render: () => (
    <Section title="Advanced" collapsible defaultCollapsed titleValue="3">
      <Row label="Diagnostics" last />
    </Section>
  ) },
  { file: `${F}Section.tsx`, component: 'Section', variant: 'collapsible', state: 'expanded', render: () => (
    <Section title="Advanced" collapsible titleValue="3">
      <Row label="Diagnostics" description="Share a log with support" last />
    </Section>
  ) },
  { file: `${F}SectionLabel.tsx`, component: 'SectionLabel', variant: 'section', state: 'default', render: () => <SectionLabel value="4">Cameras</SectionLabel> },
  { file: `${F}SectionLabel.tsx`, component: 'SectionLabel', variant: 'group', state: 'default', render: () => <SectionLabel level="group">Front yard</SectionLabel> },
  { file: `${F}Row.tsx`, component: 'Row', variant: 'value', state: 'default', render: () => <Section><Row label="Language" value="English" onPress={noop} last /></Section> },
  { file: `${F}Row.tsx`, component: 'Row', variant: 'icon-description', state: 'default', render: () => <Section><Row label="Wi-Fi only" description="Download clips on Wi-Fi" icon={Wifi} last /></Section> },
  { file: `${F}Row.tsx`, component: 'Row', variant: 'default', state: 'selected', render: () => <Section><Row label="Front door" icon={Camera} selected onPress={noop} last /></Section> },
  { file: `${F}Row.tsx`, component: 'Row', variant: 'danger', state: 'default', render: () => <Section><Row label="Remove server" icon={Trash2} danger onPress={noop} last /></Section> },
  { file: `${F}EditGrid.tsx`, component: 'EditGrid', variant: 'two-tiles', state: 'selected', render: () => (
    <EditGrid
      height={170}
      items={[{ id: 'a', label: 'First tile', left: 0, top: 0, width: 160, height: 160 }, { id: 'b', label: 'Second tile', left: 170, top: 0, width: 160, height: 75, resizable: false }]}
      selectedId="a"
      onSelect={noop}
      onDrop={noop}
      onResize={noop}
      onStep={noop}
      ghost={{ left: 170, top: 85, width: 160, height: 75 }}
      renderItem={(id) => <Section><Row label={id === 'a' ? 'First tile' : 'Second tile'} last /></Section>}
    />
  ) },
  { file: `${F}ReorderList.tsx`, component: 'ReorderList', variant: 'precedence', state: 'default', render: () => (
    <Section><ReorderList rows={[{ id: 'local', label: 'Local files', value: 'On', onPress: noop }, { id: 'first', label: 'First source', value: 'On', onPress: noop }, { id: 'other', label: 'Second source', value: 'Off', onPress: noop }]} onReorder={noop} /></Section>
  ) },
  { file: `${F}ToggleRow.tsx`, component: 'ToggleRow', variant: 'switch', state: 'on', render: () => <Section><ToggleRow label="Push alerts" description="Tell me when a person is seen" icon={Bell} value onValueChange={noop} last /></Section> },
  { file: `${F}ToggleRow.tsx`, component: 'ToggleRow', variant: 'switch', state: 'off', render: () => <Section><ToggleRow label="Push alerts" value={false} onValueChange={noop} last /></Section> },
  { file: `${F}ToggleRow.tsx`, component: 'ToggleRow', variant: 'switch', state: 'disabled', render: () => <Section><ToggleRow label="Push alerts" value disabled onValueChange={noop} last /></Section> },
  { file: `${F}SelectRow.tsx`, component: 'SelectRow', variant: 'menu', state: 'default', render: () => (
    <Section>
      <SelectRow label="Quality" icon={Settings} options={[{ value: 'auto', label: 'Auto' }, { value: 'high', label: 'High' }]} value="auto" onChange={noop} last />
    </Section>
  ) },
  { file: `${F}StepperRow.tsx`, component: 'StepperRow', variant: 'number', state: 'default', render: () => <Section><StepperRow label="Columns" value={3} min={1} max={6} onChange={noop} last /></Section> },
  { file: `${F}StepperRow.tsx`, component: 'StepperRow', variant: 'number', state: 'at-floor', render: () => <Section><StepperRow label="Columns" value={1} min={1} max={6} onChange={noop} last /></Section> },
  { file: `${F}CheckboxRow.tsx`, component: 'CheckboxRow', variant: 'checkbox', state: 'checked', render: () => <CheckboxRow label="Include audio" value onValueChange={noop} /> },
  { file: `${F}CheckboxRow.tsx`, component: 'CheckboxRow', variant: 'checkbox', state: 'unchecked', render: () => <CheckboxRow label="Include audio" value={false} onValueChange={noop} /> },
  { file: `${F}DataListRow.tsx`, component: 'DataListRow', variant: 'default', state: 'default', render: () => <DataListRow title="Garage clip" subtitle="3 parts, today 20:41" values={['2.1 GB']} status="success" onPress={noop} menu={[{ id: 'delete', label: 'Delete', onPress: noop }]} /> },
  { file: `${F}DataListRow.tsx`, component: 'DataListRow', variant: 'selection', state: 'unchecked', render: () => <DataListRow title="Garage clip" subtitle="3 parts, today 20:41" values={['2.1 GB']} status="success" selection={{ shown: true, checked: false, onToggle: noop }} /> },
  { file: `${F}DataListRow.tsx`, component: 'DataListRow', variant: 'selection', state: 'checked', render: () => <DataListRow title="Garage clip" subtitle="3 parts, today 20:41" values={['2.1 GB']} status="success" selection={{ shown: true, checked: true, onToggle: noop }} /> },
  { file: `${F}DataListRow.tsx`, component: 'DataListRow', variant: 'selection', state: 'disabled', render: () => <DataListRow title="Garage clip" subtitle="3 parts, today 20:41" status="success" selection={{ shown: true, checked: true, disabled: true, onToggle: noop }} /> },
  { file: `${F}DataListRow.tsx`, component: 'DataListRow', variant: 'selection', state: 'no-box', render: () => <DataListRow title="Garage clip" subtitle="Downloading" values={['64%']} status="info" selection={{ shown: false, checked: false, disabled: true, onToggle: noop }} /> },
  { file: `${F}TickBox.tsx`, component: 'TickBox', variant: 'mark', state: 'checked', render: () => <TickBox checked /> },
  { file: `${F}TickBox.tsx`, component: 'TickBox', variant: 'mark', state: 'unchecked', render: () => <TickBox checked={false} /> },
  { file: `${F}TickBox.tsx`, component: 'TickBox', variant: 'quiet', state: 'unchecked', render: () => <TickBox checked={false} quiet /> },
  { file: `${F}SegmentBlock.tsx`, component: 'SegmentBlock', variant: 'labelled', state: 'default', render: () => (
    <SegmentBlock label="Theme" options={[{ value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} value="system" onChange={noop} />
  ) },
  { file: `${F}KeyValueCard.tsx`, component: 'KeyValueCard', variant: 'facts', state: 'default', render: () => (
    <KeyValueCard title="Node" items={[
      { key: 'v', label: 'Version', value: '1.164.2' },
      { key: 'id', label: 'Node id', value: 'hub-main', mono: true },
      { key: 'ram', label: 'RAM', value: 7.5, unit: 'GB' },
      { key: 'disk', label: 'Disk free', value: null, unit: 'GB' },
    ]} />
  ) },
]

const surfaces: readonly GalleryEntry[] = [
  { file: `${F}EmptyState.tsx`, component: 'EmptyState', variant: 'neutral', state: 'default', render: () => <EmptyState fill={false} title="No events yet" body="Events appear here as cameras see them." action={{ label: 'Refresh', onPress: noop }} /> },
  { file: `${F}EmptyState.tsx`, component: 'EmptyState', variant: 'danger', state: 'default', render: () => <EmptyState fill={false} tone="danger" title="Could not load" body="Check the connection and try again." action={{ label: 'Retry', onPress: noop }} secondaryAction={{ label: 'Back', onPress: noop }} /> },
  { file: `${F}SkeletonBox.tsx`, component: 'SkeletonBox', variant: 'line', state: 'loading', render: () => <SkeletonBox style={styles.skeleton} /> },
  { file: `${F}GlassPanel.tsx`, component: 'GlassPanel', variant: 'default', state: 'default', render: () => (
    <GlassPanel style={styles.panel}>
      <Row label="Menu panel" icon={Star} last />
    </GlassPanel>
  ) },
]

const tiles: readonly GalleryEntry[] = [
  { file: `${F}LibraryTile.tsx`, component: 'LibraryTile', variant: 'event-frame', state: 'default', render: () => (
    <LibraryTile
      width={220} source={null} when="10:42 - 13/12" where="Front door" title="Person" accessibilityLabel="Person, front door"
      badge={<Badge label="New" tone="info" look="tint" size="sm" />}
      actions={[{ id: 'save', icon: Download, label: 'Save', onPress: noop }, { id: 'drop', icon: Trash2, label: 'Delete', tone: 'danger', onPress: noop }]}
      onPress={noop}
    />
  ) },
  { file: `${F}LibraryTile.tsx`, component: 'LibraryTile', variant: 'event-square', state: 'loading', render: () => (
    <LibraryTile width={160} shape="square" source={null} loading title="Vehicle" titleMuted accessibilityLabel="Vehicle" onPress={noop} />
  ) },
  { file: `${F}LibraryTile.tsx`, component: 'LibraryTile', variant: 'plate', state: 'selected', render: () => (
    <LibraryTile width={160} source={null} title="AB 123 CD" titleMono selectionMode selected accessibilityLabel="Plate AB 123 CD" onPress={noop} />
  ) },
  { file: `${F}LibraryTile.tsx`, component: 'LibraryTile', variant: 'event-frame', state: 'faded', render: () => (
    <LibraryTile width={160} source={null} title="Person" faded settled accessibilityLabel="Person, past retention" onPress={noop} />
  ) },
]

export const ROW_ENTRIES: readonly GalleryEntry[] = [...settings, ...surfaces, ...tiles]

const styles = StyleSheet.create({
  skeleton: { height: 16, width: 220, borderRadius: RADIUS.md },
  panel: { padding: SPACING.md },
})
