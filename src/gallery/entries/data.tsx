// i18n-ok-file: sample fixture text of the design gallery (planning#1208); never shown to an operator
import React from 'react'
import { View, StyleSheet, Text } from 'react-native'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING } from '../../theme/tokens.js'
import { CatalogIconPicker } from '../../components/ui/CatalogIconPicker.js'
import { CodeBlock } from '../../components/ui/CodeBlock.js'
import { PaletteRoleSwatches } from '../../components/ui/PaletteRoleSwatches.js'
import { SaveDiscardBar } from '../../components/ui/SaveDiscardBar.js'
import { Slider } from '../../components/ui/Slider.js'
import { TextField } from '../../components/ui/TextField.js'
import { JobProgress } from '../../components/ui/JobProgress.js'
import { LogView } from '../../components/ui/LogView.js'
import { plainLogLines } from '../../components/ui/log-plain-model.js'
import type { LogViewLine } from '../../components/ui/log-view-model.js'
import { OptionRow } from '../../components/ui/OptionRow.js'
import { ProgressRing } from '../../components/ui/ProgressRing.js'
import { ProgressStrip } from '../../components/ui/ProgressStrip.js'
import { ScopeBar } from '../../components/ui/ScopeBar.js'
import { SearchField } from '../../components/ui/SearchField.js'
import { SelectionBar } from '../../components/ui/SelectionBar.js'
import { SecretField } from '../../components/ui/SecretField.js'
import { SegmentedControl } from '../../components/ui/SegmentedControl.js'
import { SegmentedTabs } from '../../components/ui/SegmentedTabs.js'
import { SettingsFrame, type SettingsFrameTab } from '../../plugins/settings-frame.js'
import { Sparkline } from '../../components/ui/Sparkline.js'
import { StatTile } from '../../components/ui/StatTile.js'
import { ThumbnailImage } from '../../components/ui/ThumbnailImage.js'
import type { GalleryEntry } from '../gallery-types.js'

const noop = (): void => undefined
const F = 'src/components/ui/'
const FRAME_TABS: readonly SettingsFrameTab[] = [
  { id: 'you', label: 'You', render: () => <SaveDiscardBar message="1 change" onSave={noop} onDiscard={noop} /> },
  { id: 'library', label: 'Library', render: () => <View /> },
]

const THUMB_PX = 48
const THUMB_URI = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill-opacity="0.5"/></svg>')}`
const SERIES = [12, 18, 15, 30, 42, null, null, 35, 28, 40, 55, 48]
const PLAIN = plainLogLines('server:\n  address: 0.0.0.0\n  port: 8080\n')
const LOGS: readonly LogViewLine[] = [
  { id: '1', time: '2026-12-13T10:20:30.100Z', level: 'debug', message: 'poll tick', scope: 'scheduler' },
  { id: '2', time: '2026-12-13T10:20:31.200Z', level: 'info', message: 'runner started', scope: 'orchestrator' },
  { id: '3', time: '2026-12-13T10:20:32.300Z', level: 'warn', message: 'slow response from node-2 (1.8 s)', scope: 'mesh' },
  { id: '4', time: '2026-12-13T10:20:33.400Z', level: 'error', message: 'update failed: EACCES', scope: 'updater' },
]

function StripFixture({ progress }: { readonly progress: { readonly kind: 'known'; readonly fraction: number } | { readonly kind: 'unknown' } }): React.JSX.Element {
  const { colors } = useTheme()
  return <ProgressStrip progress={progress} width={280} color={colors.primary} trackColor={colors.border} height={4} />
}

function RingCentre(): React.JSX.Element {
  const { colors } = useTheme()
  return <Text style={{ color: colors.foreground }}>40%</Text>
}

const ROLE_CHOICES = [
  { id: 'primary', role: 'primary', label: 'Accent' },
  { id: 'live', role: 'live', label: 'Live' },
  { id: 'info', role: 'info', label: 'Info' },
  { id: 'success', role: 'success', label: 'Secured' },
  { id: 'warning', role: 'warning', label: 'Warning' },
] as const

const NAV_OPTIONS = [{ value: 'live', label: 'Live' }, { value: 'recorded', label: 'Recorded' }, { value: 'events', label: 'Events' }]

export const DATA_ENTRIES: readonly GalleryEntry[] = [
  { file: `${F}ProgressRing.tsx`, component: 'ProgressRing', variant: 'default', state: 'unknown', render: () => <ProgressRing value={null} label="Download" /> },
  { file: `${F}ProgressRing.tsx`, component: 'ProgressRing', variant: 'default', state: 'zero', render: () => <ProgressRing value={0} label="Download" /> },
  { file: `${F}ProgressRing.tsx`, component: 'ProgressRing', variant: 'centre', state: 'partial', render: () => <ProgressRing value={0.4} label="Download"><RingCentre /></ProgressRing> },
  { file: `${F}ProgressRing.tsx`, component: 'ProgressRing', variant: 'default', state: 'full', render: () => <ProgressRing value={1} label="Download" /> },
  { file: `${F}OptionRow.tsx`, component: 'OptionRow', variant: 'default', state: 'idle', render: () => <OptionRow label="Paris" state="idle" onPress={noop} /> },
  { file: `${F}OptionRow.tsx`, component: 'OptionRow', variant: 'default', state: 'chosen', render: () => <OptionRow label="Lyon" state="chosen" onPress={noop} /> },
  { file: `${F}OptionRow.tsx`, component: 'OptionRow', variant: 'default', state: 'right', render: () => <OptionRow label="Marseille" state="right" onPress={noop} /> },
  { file: `${F}OptionRow.tsx`, component: 'OptionRow', variant: 'default', state: 'wrong', render: () => <OptionRow label="Toulouse" state="wrong" onPress={noop} /> },
  { file: `${F}OptionRow.tsx`, component: 'OptionRow', variant: 'default', state: 'disabled', render: () => <OptionRow label="Nice" state="idle" disabled onPress={noop} /> },
  { file: `${F}OptionRow.tsx`, component: 'OptionRow', variant: 'long-text', state: 'wrong', render: () => <OptionRow label="The river that runs through the middle of the old town and then out to the sea past the harbour" state="wrong" onPress={noop} /> },
  { file: `${F}SegmentedControl.tsx`, component: 'SegmentedControl', variant: 'solid', state: 'default', render: () => <SegmentedControl options={NAV_OPTIONS} value="live" onChange={noop} /> },
  { file: `${F}SegmentedControl.tsx`, component: 'SegmentedControl', variant: 'solid-small', state: 'default', render: () => <SegmentedControl size="sm" options={NAV_OPTIONS} value="recorded" onChange={noop} /> },
  { file: `${F}Slider.tsx`, component: 'Slider', variant: 'default', state: 'default', render: () => <Slider label="Position" valueText="35%" value={35} min={0} max={100} step={1} onCommit={noop} /> },
  { file: `${F}Slider.tsx`, component: 'Slider', variant: 'default', state: 'unknown', render: () => <Slider label="Position" valueText="Unknown" value={null} min={0} max={100} step={1} onCommit={noop} /> },
  { file: `${F}Slider.tsx`, component: 'Slider', variant: 'default', state: 'disabled', render: () => <Slider label="Position" valueText="35%" value={35} min={0} max={100} step={1} onCommit={noop} disabled /> },
  { file: `${F}TextField.tsx`, component: 'TextField', variant: 'default', state: 'empty', render: () => <TextField label="Name" placeholder="Living room temperature" value="" onChangeText={noop} /> },
  { file: `${F}TextField.tsx`, component: 'TextField', variant: 'suffix', state: 'filled', render: () => <TextField label="Maximum" value="100" suffix="%" onChangeText={noop} /> },
  { file: `${F}TextField.tsx`, component: 'TextField', variant: 'default', state: 'error', render: () => <TextField label="Name" value="" error="Give the widget a name." onChangeText={noop} /> },
  { file: `${F}PaletteRoleSwatches.tsx`, component: 'PaletteRoleSwatches', variant: 'roles', state: 'default', render: () => <PaletteRoleSwatches choices={ROLE_CHOICES} value="live" onChange={noop} /> },
  { file: `${F}PaletteRoleSwatches.tsx`, component: 'PaletteRoleSwatches', variant: 'roles', state: 'disabled', render: () => <PaletteRoleSwatches choices={ROLE_CHOICES} value="primary" onChange={noop} disabled /> },
  { file: `${F}CatalogIconPicker.tsx`, component: 'CatalogIconPicker', variant: 'default', state: 'no-icon', render: () => <CatalogIconPicker label="Icon" defaultLabel="Default icon" value={null} onChange={noop} /> },
  { file: `${F}CatalogIconPicker.tsx`, component: 'CatalogIconPicker', variant: 'default', state: 'picked', render: () => <CatalogIconPicker label="Icon" defaultLabel="Default icon" value="lightbulb" onChange={noop} /> },
  { file: `${F}SaveDiscardBar.tsx`, component: 'SaveDiscardBar', variant: 'with-message', state: 'dirty', render: () => <SaveDiscardBar message="Unsaved changes" onSave={noop} onDiscard={noop} /> },
  { file: `${F}SaveDiscardBar.tsx`, component: 'SaveDiscardBar', variant: 'plain', state: 'clean', render: () => <SaveDiscardBar dirty={false} onSave={noop} onDiscard={noop} /> },
  { file: `${F}SaveDiscardBar.tsx`, component: 'SaveDiscardBar', variant: 'plain', state: 'saving', render: () => <SaveDiscardBar saving onSave={noop} onDiscard={noop} /> },
  {
    file: `${F}SelectionBar.tsx`, component: 'SelectionBar', variant: 'one-action', state: 'default',
    render: () => <View style={styles.page}><SelectionBar actions={[{ id: 'delete', label: 'Delete 3 from the history', icon: 'trash', destructive: true, onPress: noop }]} note="The files stay where they are.">{null}</SelectionBar></View>,
  },
  {
    file: `${F}SelectionBar.tsx`, component: 'SelectionBar', variant: 'four-actions', state: 'busy',
    render: () => (
      <View style={styles.page}>
        <SelectionBar
          actions={[
            { id: 'pause', label: 'Pause', icon: 'pause', busy: true, onPress: noop },
            { id: 'resume', label: 'Resume', icon: 'play', disabled: true, onPress: noop },
            { id: 'check', label: 'Check now', icon: 'refresh', onPress: noop },
            { id: 'stop', label: 'Stop following', icon: 'trash', destructive: true, onPress: noop },
          ]}
          note="Pausing 2 of 3"
        >
          {null}
        </SelectionBar>
      </View>
    ),
  },
  {
    file: `${F}SelectionBar.tsx`, component: 'SelectionBar', variant: 'soft', state: 'default',
    render: () => (
      <View style={styles.page}>
        <SelectionBar
          look="soft"
          actions={[
            { id: 'style', label: 'Style', icon: 'star', onPress: noop },
            { id: 'name', label: 'Name', icon: 'pencil', onPress: noop },
            { id: 'when', label: 'When', icon: 'eye', onPress: noop },
            { id: 'remove', label: 'Remove', icon: 'x', onPress: noop },
          ]}
        >
          {null}
        </SelectionBar>
      </View>
    ),
  },
  { file: `${F}ScopeBar.tsx`, component: 'ScopeBar', variant: 'glass', state: 'default', render: () => <ScopeBar safeArea={false} options={NAV_OPTIONS} value="events" onChange={noop} /> },
  {
    file: `${F}SegmentedTabs.tsx`, component: 'SegmentedTabs', variant: 'counts', state: 'default',
    render: () => <SegmentedTabs options={[{ id: 'nodes', label: 'Nodes' }, { id: 'addons', label: 'Addons', count: 12 }, { id: 'logs', label: 'Logs', disabled: true }]} value="addons" onChange={noop} />,
  },
  {
    file: `${F}SegmentedTabs.tsx`, component: 'SegmentedTabs', variant: 'unsaved', state: 'default',
    render: () => <SegmentedTabs options={[{ id: 'you', label: 'You', dot: true }, { id: 'library', label: 'Library', dot: true }, { id: 'people', label: 'People' }]} value="library" onChange={noop} />,
  },
  {
    file: 'src/plugins/settings-frame.tsx', component: 'SettingsFrame', variant: 'tabs', state: 'default',
    render: () => <View style={styles.page}><SettingsFrame tabs={FRAME_TABS} /></View>,
  },
  {
    file: `${F}SegmentedTabs.tsx`, component: 'SegmentedTabs', variant: 'scrolling', state: 'default',
    render: () => <SegmentedTabs options={['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id, label: `Section ${id.toUpperCase()}` }))} value="c" onChange={noop} />,
  },
  {
    file: `${F}SegmentedTabs.tsx`, component: 'SegmentedTabs', variant: 'four-labels', state: 'default',
    render: () => <SegmentedTabs options={['Overview', 'Logs', 'Events', 'State'].map((label) => ({ id: label, label }))} value="Overview" onChange={noop} />,
  },
  { file: `${F}ThumbnailImage.tsx`, component: 'ThumbnailImage', variant: 'svg', state: 'default', render: () => <ThumbnailImage uri={THUMB_URI} mediaType="image/svg+xml" size={THUMB_PX} style={{ width: THUMB_PX, height: THUMB_PX }} onError={noop} /> },
  { file: `${F}SearchField.tsx`, component: 'SearchField', variant: 'default', state: 'empty', render: () => <SearchField value="" onChange={noop} placeholder="Search addons" /> },
  { file: `${F}SearchField.tsx`, component: 'SearchField', variant: 'default', state: 'filled', render: () => <SearchField value="pipeline" onChange={noop} placeholder="Search addons" /> },
  { file: `${F}SecretField.tsx`, component: 'SecretField', variant: 'stored', state: 'set', render: () => <SecretField label="API token" isSet change={{ kind: 'keep' }} onChange={noop} /> },
  { file: `${F}SecretField.tsx`, component: 'SecretField', variant: 'empty', state: 'not-set', render: () => <SecretField label="API token" isSet={false} change={{ kind: 'keep' }} onChange={noop} /> },
  { file: `${F}SecretField.tsx`, component: 'SecretField', variant: 'stored', state: 'clearing', render: () => <SecretField label="API token" isSet change={{ kind: 'clear' }} onChange={noop} /> },
  { file: `${F}SecretField.tsx`, component: 'SecretField', variant: 'empty', state: 'error', render: () => <SecretField label="API token" isSet={false} change={{ kind: 'keep' }} onChange={noop} error="Required" /> },
  {
    file: `${F}StatTile.tsx`, component: 'StatTile', variant: 'value', state: 'trend-down',
    render: () => <View style={styles.row}><StatTile label="CPU" value={42} unit="%" trend={{ delta: 3, goodWhen: 'down' }}><Sparkline samples={SERIES} label="CPU, last 12 readings" /></StatTile></View>,
  },
  { file: `${F}StatTile.tsx`, component: 'StatTile', variant: 'value', state: 'unknown', render: () => <View style={styles.row}><StatTile label="Memory" value={null} unit="GB" /></View> },
  { file: `${F}Sparkline.tsx`, component: 'Sparkline', variant: 'primary', state: 'gap', render: () => <Sparkline samples={SERIES} label="With a gap" /> },
  { file: `${F}Sparkline.tsx`, component: 'Sparkline', variant: 'warning', state: 'isolated-points', render: () => <Sparkline samples={[null, 4, null, 9, null]} label="Isolated points" tone="warning" /> },
  { file: `${F}Sparkline.tsx`, component: 'Sparkline', variant: 'muted', state: 'empty', render: () => <Sparkline samples={[]} label="Empty" tone="muted" /> },
  { file: `${F}JobProgress.tsx`, component: 'JobProgress', variant: 'job', state: 'queued', render: () => <JobProgress title="Update addon-pipeline" state={{ kind: 'queued' }} /> },
  { file: `${F}JobProgress.tsx`, component: 'JobProgress', variant: 'job', state: 'running', render: () => <JobProgress title="Update addon-pipeline" state={{ kind: 'running', progress: { kind: 'known', fraction: 0.62 } }} /> },
  { file: `${F}JobProgress.tsx`, component: 'JobProgress', variant: 'job', state: 'succeeded', render: () => <JobProgress title="Restart runner" state={{ kind: 'succeeded' }} /> },
  { file: `${F}JobProgress.tsx`, component: 'JobProgress', variant: 'job', state: 'failed', render: () => <JobProgress title="Update addon-ai" state={{ kind: 'failed', error: { name: 'EACCES', message: 'permission denied' } }} onRetry={noop} /> },
  { file: `${F}ProgressStrip.tsx`, component: 'ProgressStrip', variant: 'known', state: 'default', render: () => <StripFixture progress={{ kind: 'known', fraction: 0.4 }} /> },
  { file: `${F}ProgressStrip.tsx`, component: 'ProgressStrip', variant: 'unknown', state: 'sweeping', render: () => <StripFixture progress={{ kind: 'unknown' }} /> },
  { file: `${F}LogView.tsx`, component: 'LogView', variant: 'lines', state: 'default', render: () => <View style={styles.logs}><LogView lines={LOGS} /></View> },
  { file: `${F}LogView.tsx`, component: 'LogView', variant: 'plain', state: 'default', render: () => <View style={styles.logs}><LogView mode="plain" lines={PLAIN} partLabel="Last 1 MB of 48 MB" /></View> },
  { file: `${F}CodeBlock.tsx`, component: 'CodeBlock', variant: 'json', state: 'default', render: () => <CodeBlock code={{ node: 'hub-main', runners: [{ id: 'pipeline', state: 'running' }] }} /> },
]

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: SPACING.lg, alignItems: 'flex-start' },
  logs: { height: 200 },
  // The bar floats over the lower edge of a page: this is the page.
  page: { height: 180 },
})
