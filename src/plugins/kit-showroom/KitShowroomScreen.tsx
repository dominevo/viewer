// i18n-ok-file: development-only showroom of the plugin kit; its sample text is never shown to an operator
/**
 * KitShowroomScreen — every plugin-kit component of planning#1178 in each of its states, on one
 * page, for screenshots and for judging a change at a glance. Development builds only
 * (`app/(app)/(active-app)/(viewer)/kit-showroom.tsx` redirects away in a release build).
 */
import React, { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useShellHeader } from '../../shell/use-shell-header.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { Button } from '../../components/ui/Button.js'
import { CodeBlock } from '../../components/ui/CodeBlock.js'
import { FilterChips } from '../../components/ui/FilterChips.js'
import { FormSheet } from '../../components/ui/FormSheet.js'
import { JobProgress } from '../../components/ui/JobProgress.js'
import { KeyboardAwareScrollView } from '../../components/ui/KeyboardInset.js'
import { KeyValueCard } from '../../components/ui/KeyValueCard.js'
import { LogView } from '../../components/ui/LogView.js'
import { SearchField } from '../../components/ui/SearchField.js'
import { SecretField } from '../../components/ui/SecretField.js'
import { SegmentedTabs } from '../../components/ui/SegmentedTabs.js'
import { SettingsFrame } from '../settings-frame.js'
import { Sparkline } from '../../components/ui/Sparkline.js'
import { StatTile } from '../../components/ui/StatTile.js'
import { StatusPill } from '../../components/ui/StatusPill.js'
import { STATUS_KINDS } from '../../components/ui/status-pill-model.js'
import type { SecretChange } from '../../components/ui/secret-field-model.js'
import type { LogViewLine } from '../../components/ui/log-view-model.js'
import { OptionRow } from '../../components/ui/OptionRow.js'
import { ProgressRing } from '../../components/ui/ProgressRing.js'
import { ProgressStrip } from '../../components/ui/ProgressStrip.js'
import { Row } from '../../components/ui/Row.js'
import { SaveDiscardBar } from '../../components/ui/SaveDiscardBar.js'
import { Section } from '../../components/ui/Section.js'
import { Wifi } from '../../lib/icons.js'
import { useKitNetwork } from '../kit-network.js'
import { KitRichText } from '../KitRichText.js'
import { useKitClipboard } from '../kit-clipboard.js'
import { useKitShareFile } from '../kit-share-file.js'
import { useKitShareMedia } from '../kit-share-media.js'
import { Timeline, type TimelineThumbArgs } from '../../timeline/Timeline.js'
import type { TimelineItem } from '../../timeline/timeline-item.js'

const SERIES = [12, 18, 15, 30, 42, null, null, 35, 28, 40, 55, 48]
const LOGS: readonly LogViewLine[] = [
  { id: '1', time: '2026-12-13T10:20:30.100Z', level: 'debug', message: 'poll tick', scope: 'scheduler' },
  { id: '2', time: '2026-12-13T10:20:31.200Z', level: 'info', message: 'runner started', scope: 'orchestrator' },
  { id: '3', time: '2026-12-13T10:20:32.300Z', level: 'warn', message: 'slow response from node-2 (1.8 s)', scope: 'mesh' },
  { id: '4', time: '2026-12-13T10:20:33.400Z', level: 'error', message: 'update failed: EACCES /data/addons/@dominevo/pipeline', scope: 'updater' },
  { id: '5', time: '2026-12-13T10:20:34.500Z', level: 'info', message: 'retrying in 5 s', scope: 'updater' },
]

const TIMELINE_NOW = Date.UTC(2026, 11, 13, 12, 0, 0)
const TIMELINE_MIN = 60_000
const timelineItem = (id: string, minutesAgo: number, kind: string, caption: string): TimelineItem => ({
  id,
  atMs: TIMELINE_NOW - minutesAgo * TIMELINE_MIN,
  kind,
  deviceId: 0,
  caption,
  thumbnail: null,
  members: [],
})
const TIMELINE_ITEMS: readonly TimelineItem[] = [
  timelineItem('t1', 4, 'person', 'Front door'),
  timelineItem('t2', 6, 'vehicle', 'Driveway'),
  timelineItem('t3', 38, 'person', 'Garden'),
  timelineItem('t4', 95, 'animal', 'Back yard'),
  timelineItem('t5', 180, 'person', 'Hallway'),
]
const TIMELINE_WINDOW = { fromMs: TIMELINE_NOW - 6 * 60 * TIMELINE_MIN, toMs: TIMELINE_NOW }

function TimelineThumb({ item, width, height }: TimelineThumbArgs): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={[styles.thumb, { width, height, backgroundColor: colors.surfaceHover }]}>
      <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.sm }}>{item.kind}</Text>
    </View>
  )
}

function Block({ title, children }: { readonly title: string; readonly children: React.ReactNode }): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={styles.block}>
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.foregroundMuted }]}>{title}</Text>
      {children}
    </View>
  )
}

const RICH_SAMPLE = 'A <b>person</b> was seen at the <i>front door</i>.<br>See <a href="https://example.test/clip">the clip</a> or **markdown** with `code`.\n\n- first item\n- second item\n\n<ol><li>one</li><li>two</li></ol><script>run()</script>'

const SHOWROOM_TABS = [
  { id: 'you', label: 'You', render: () => <SaveDiscardBar message="1 change" onSave={() => undefined} onDiscard={() => undefined} /> },
  { id: 'library', label: 'Library', render: () => <View /> },
]

export function KitShowroomScreen(): React.JSX.Element {
  const clipboard = useKitClipboard()
  const file = useKitShareFile()
  const media = useKitShareMedia()
  const [actionResult, setActionResultText] = useState('')
  const setActionResult = (what: string, outcome: boolean | string): void => setActionResultText(`${what}: ${String(outcome)}`)
  const { colors } = useTheme()
  const network = useKitNetwork()
  useShellHeader({ title: 'Kit showroom', back: 'auto' })
  const [tab, setTab] = useState('nodes')
  const [many, setMany] = useState('a')
  const [view, setView] = useState('timeline')
  const [query, setQuery] = useState('')
  const [multi, setMulti] = useState<readonly string[]>(['online'])
  const [single, setSingle] = useState<readonly string[]>([])
  const [secretSet, setSecretSet] = useState<SecretChange>({ kind: 'keep' })
  const [secretNew, setSecretNew] = useState<SecretChange>({ kind: 'keep' })
  const [secretClear, setSecretClear] = useState<SecretChange>({ kind: 'clear' })
  const [sheet, setSheet] = useState(false)
  const [values, setValues] = useState<Record<string, string>>({ name: '', url: 'hub.local' })
  const [token, setToken] = useState<SecretChange>({ kind: 'keep' })

  return (
    <KeyboardAwareScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={[styles.page, { paddingTop: SPACING.xl }]}>
      <Block title="StatusPill">
        <View style={styles.wrap}>
          {STATUS_KINDS.map((s) => (
            <StatusPill key={s} status={s} />
          ))}
          <StatusPill status="online" size="sm" label="3 nodes up" />
        </View>
      </Block>

      <Block title="StatTile">
        <View style={styles.row}>
          <StatTile label="CPU" value={42} unit="%" trend={{ delta: 3, goodWhen: 'down' }}>
            <Sparkline samples={SERIES} label="CPU, last 12 readings" />
          </StatTile>
          <StatTile label="Memory" value={null} unit="GB" />
        </View>
        <View style={styles.row}>
          <StatTile label="Errors" value={0} trend={{ delta: -2, goodWhen: 'down' }} />
          <StatTile label="Uptime" value="3d 4h" />
        </View>
      </Block>

      <Block title="KeyValueCard">
        <KeyValueCard
          title="Node"
          items={[
            { key: 'v', label: 'Version', value: '1.164.2' },
            { key: 'id', label: 'Node id', value: 'hub-main', mono: true },
            { key: 'ram', label: 'RAM', value: 7.5, unit: 'GB' },
            { key: 'disk', label: 'Disk free', value: null, unit: 'GB' },
          ]}
        />
      </Block>

      <Block title="Sparkline">
        <View style={styles.row}>
          <Sparkline samples={SERIES} label="With a gap" tone="primary" />
          <Sparkline samples={[3, 3, 3, 3]} label="Flat" tone="info" />
          <Sparkline samples={[null, 4, null, 9, null]} label="Isolated points" tone="warning" />
          <Sparkline samples={[]} label="Empty" tone="muted" />
        </View>
      </Block>

      <Block title="SegmentedTabs">
        <SegmentedTabs
          options={[{ id: 'nodes', label: 'Nodes' }, { id: 'addons', label: 'Addons', count: 12 }, { id: 'logs', label: 'Logs', disabled: true }]}
          value={tab}
          onChange={setTab}
        />
        <SegmentedTabs
          options={[{ id: 'timeline', label: 'Timeline' }, { id: 'list', label: 'List' }]}
          value={view}
          onChange={setView}
        />
        <SegmentedTabs
          options={['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id, label: `Section ${id.toUpperCase()}`, count: id === 'c' ? 0 : null }))}
          value={many}
          onChange={setMany}
        />
      </Block>

      <Block title="SearchField + FilterChips">
        <SearchField value={query} onChange={setQuery} placeholder="Search addons" />
        <FilterChips
          options={[{ id: 'online', label: 'Online' }, { id: 'failed', label: 'Failed' }, { id: 'updating', label: 'Updating' }, { id: 'off', label: 'Disabled', disabled: true }]}
          selected={multi}
          onChange={setMulti}
        />
        <FilterChips options={[{ id: 'hub', label: 'Hub' }, { id: 'agent', label: 'Agents' }]} selected={single} onChange={setSingle} mode="single" />
      </Block>

      <Block title="LogView">
        <View style={styles.logs}>
          <LogView lines={LOGS} />
        </View>
      </Block>

      <Block title="JobProgress">
        <JobProgress title="Update addon-pipeline" state={{ kind: 'queued' }} />
        <JobProgress title="Update addon-pipeline" state={{ kind: 'running', progress: { kind: 'known', fraction: 0.62 } }} />
        <JobProgress title="Apply server update" state={{ kind: 'running', progress: { kind: 'unknown' } }} />
        <JobProgress title="Restart runner" state={{ kind: 'succeeded' }} />
        <JobProgress title="Update addon-ai" state={{ kind: 'failed', error: { name: 'EACCES', message: 'permission denied, open /data/addons' } }} onRetry={() => undefined} />
      </Block>

      <Block title="SecretField">
        <SecretField label="API token (set)" isSet change={secretSet} onChange={setSecretSet} />
        <SecretField label="API token (not set)" isSet={false} change={secretNew} onChange={setSecretNew} />
        <SecretField label="API token (clearing)" isSet change={secretClear} onChange={setSecretClear} />
        <SecretField label="API token (error)" isSet={false} change={{ kind: 'keep' }} onChange={() => undefined} error="Required" />
      </Block>

      <Block title="FormSheet">
        <Button label="Open form" kind="secondary" onPress={() => setSheet(true)} />
        <FormSheet
          visible={sheet}
          title="Add integration"
          fields={[
            { id: 'name', label: 'Name', required: true },
            { id: 'url', label: 'Address', help: 'Host or URL' },
            { id: 'token', label: 'Token', kind: 'secret', required: true, isSet: false },
          ]}
          values={values}
          secrets={{ token }}
          onChange={(id, v) => setValues((p) => ({ ...p, [id]: v }))}
          onSecretChange={(_id, c) => setToken(c)}
          onSubmit={() => setSheet(false)}
          onCancel={() => setSheet(false)}
        />
      </Block>

      <Block title="Timeline">
        <View style={styles.timeline}>
          <Timeline
            items={TIMELINE_ITEMS}
            window={TIMELINE_WINDOW}
            zoomIndex={2}
            zoomControls
            merge
            flat
            onLongPressEntry={(item) => void media.share({ url: `/showroom/${item.id}.jpg` }).then((outcome) => setActionResult('share', outcome))}
            renderThumb={TimelineThumb}
            captionFor={(item) => item.caption ?? item.kind}
            filters={{ label: 'Filters', active: false, render: (close) => <Button label="Close filters" kind="secondary" onPress={close} /> }}
          />
        </View>
      </Block>

      <Block title="ProgressRing">
        <View style={styles.wrap}>
          {[null, 0, 0.4, 1].map((value) => (
            <View key={String(value)} style={styles.ringCell}>
              <ProgressRing value={value} label={`Ring ${String(value)}`}>
                <Text style={{ color: colors.foreground, fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium }}>{value === null ? '—' : `${String(Math.round(value * 100))}%`}</Text>
              </ProgressRing>
              <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.sm }}>{value === null ? 'null' : String(value)}</Text>
            </View>
          ))}
          <ProgressRing value={0.7} size={36} strokeWidth={4} />
        </View>
        <ProgressStrip progress={{ kind: 'known', fraction: 0.4 }} width={300} color={colors.primary} trackColor={colors.surfaceHover} height={6} />
        <ProgressStrip progress={{ kind: 'unknown' }} width={300} color={colors.primary} trackColor={colors.surfaceHover} height={6} />
      </Block>

      <Block title="OptionRow">
        <OptionRow label="Paris" state="idle" onPress={() => undefined} />
        <OptionRow label="Lyon" state="chosen" onPress={() => undefined} />
        <OptionRow label="Marseille" state="right" onPress={() => undefined} />
        <OptionRow label="Toulouse" state="wrong" onPress={() => undefined} />
        <OptionRow label="Nice" state="idle" disabled onPress={() => undefined} />
        <OptionRow label="The river that runs through the middle of the old town and then out to the sea past the harbour, where the ferries leave every hour" state="wrong" onPress={() => undefined} />
      </Block>

      <Block title="Row, Button and SaveDiscardBar">
        <Section>
          <Row label="Network" description={`Link kind: ${network === null ? 'unknown' : network.kind}`} icon={Wifi} value="Wi-Fi" onPress={() => undefined} last />
        </Section>
        <View style={styles.wrap}>
          <Button label="Primary" onPress={() => undefined} />
          <Button label="Secondary" kind="secondary" onPress={() => undefined} />
          <Button label="Danger" kind="danger" onPress={() => undefined} />
        </View>
        <SaveDiscardBar message="2 changes" onSave={() => undefined} onDiscard={() => undefined} />
      </Block>

      <Block title="SettingsFrame">
        <View style={styles.frame}>
          <SettingsFrame tabs={SHOWROOM_TABS} />
        </View>
      </Block>

      <Block title="Category colours and larger type">
        <View style={styles.wrap}>
          {([['A', colors.categoryA], ['B', colors.categoryB], ['C', colors.categoryC]] as const).map(([name, color]) => (
            <View key={name} style={styles.ringCell}>
              <View style={[styles.swatch, { backgroundColor: color }]} />
              <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.sm }}>{`category ${name}`}</Text>
            </View>
          ))}
        </View>
        <Text style={{ color: colors.foreground, fontSize: TYPOGRAPHY.size.xl }}>xl 20</Text>
        <Text style={{ color: colors.foreground, fontSize: TYPOGRAPHY.size.xxl }}>xxl 26</Text>
        <Text style={{ color: colors.foreground, fontSize: TYPOGRAPHY.size.xxxl }}>xxxl 30</Text>
      </Block>

      <Block title="KitRichText">
        <KitRichText text={RICH_SAMPLE} />
        <KitRichText muted numberOfLines={2} text="A muted body cut at two lines: <b>Person</b> at the front door, then a vehicle in the driveway, then the garden camera saw an animal near the gate." />
      </Block>

      <Block title="Clipboard and share file">
        <View style={styles.wrap}>
          <Button label="Copy text" kind="secondary" onPress={() => void clipboard.copy('Kit showroom text').then((ok) => setActionResult('copy', ok))} />
          <Button label="Share a file" kind="secondary" onPress={() => void file.share({ name: 'kit-showroom.txt', mimeType: 'text/plain', text: 'Kit showroom file' }).then((outcome) => setActionResult('share', outcome))} />
        </View>
        <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.sm }}>{actionResult}</Text>
      </Block>

      <Block title="CodeBlock">
        <CodeBlock code={{ node: 'hub-main', runners: [{ id: 'pipeline', state: 'running', restarts: 0 }], note: 'a long line that must scroll sideways instead of wrapping around the card' }} />
      </Block>
    </KeyboardAwareScrollView>
  )
}

const styles = StyleSheet.create({
  frame: { height: 220 },
  page: { paddingHorizontal: SCREEN_GUTTER, paddingBottom: SPACING['3xl'], gap: SPACING['2xl'] },
  block: { gap: SPACING.lg },
  heading: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.bold, textTransform: 'uppercase' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md },
  row: { flexDirection: 'row', gap: SPACING.lg, alignItems: 'flex-start' },
  logs: { height: 220 },
  timeline: { height: 420 },
  ringCell: { alignItems: 'center', gap: SPACING.md },
  swatch: { width: 56, height: 32, borderRadius: RADIUS.md },
  thumb: { alignItems: 'center', justifyContent: 'center' },
})
