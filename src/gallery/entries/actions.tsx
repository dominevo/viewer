// i18n-ok-file: sample fixture text of the design gallery (planning#1208); never shown to an operator
import React from 'react'
import { View, StyleSheet } from 'react-native'
import { Bell, Download, Star } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING } from '../../theme/tokens.js'
import { Badge } from '../../components/ui/Badge.js'
import type { BadgeLook, BadgeTone } from '../../components/ui/badge-colors.js'
import { Button, type ButtonKind } from '../../components/ui/Button.js'
import { ChipMultiselect } from '../../components/ui/ChipMultiselect.js'
import { FilterChip } from '../../components/ui/FilterChip.js'
import { FilterChips } from '../../components/ui/FilterChips.js'
import { GlassButton } from '../../components/ui/GlassButton.js'
import { MediaBadge } from '../../components/ui/MediaBadge.js'
import { MenuRow } from '../../components/ui/MenuRow.js'
import { StatusPill } from '../../components/ui/StatusPill.js'
import { STATUS_KINDS } from '../../components/ui/status-pill-model.js'
import type { GalleryEntry } from '../gallery-types.js'

const noop = (): void => undefined

/** A control keeps its own width in the gallery: a stage would stretch it across the page and misdraw the component. */
function Hug({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
  return <View style={styles.hug}>{children}</View>
}

/** A small face before a chip's label, as an app would draw one. */
function Face(): React.JSX.Element {
  const { colors } = useTheme()
  return <View style={[styles.face, { backgroundColor: colors.info }]} />
}
const F = 'src/components/ui/'

const KINDS: readonly ButtonKind[] = ['primary', 'secondary', 'danger']
const TONES: readonly BadgeTone[] = ['success', 'warning', 'danger', 'info', 'primary', 'neutral']
const LOOKS: readonly BadgeLook[] = ['fill', 'outline', 'tint']

const buttons: readonly GalleryEntry[] = KINDS.flatMap((kind) => [
  { file: `${F}Button.tsx`, component: 'Button', variant: kind, state: 'default', render: () => <Hug><Button label="Save" kind={kind} onPress={noop} /></Hug> },
  { file: `${F}Button.tsx`, component: 'Button', variant: kind, state: 'disabled', render: () => <Hug><Button label="Save" kind={kind} disabled onPress={noop} /></Hug> },
  { file: `${F}Button.tsx`, component: 'Button', variant: kind, state: 'busy', render: () => <Hug><Button label="Saving" kind={kind} busy onPress={noop} /></Hug> },
])

const badges: readonly GalleryEntry[] = [
  ...LOOKS.map((look) => ({
    file: `${F}Badge.tsx`, component: 'Badge', variant: look, state: 'tones',
    render: () => (
      <View style={styles.wrap}>
        {TONES.map((tone) => <Badge key={tone} label={tone} tone={tone} look={look} />)}
      </View>
    ),
  })),
  { file: `${F}Badge.tsx`, component: 'Badge', variant: 'small', state: 'default', render: () => <Hug><Badge label="Small" size="sm" tone="info" /></Hug> },
  { file: `${F}Badge.tsx`, component: 'Badge', variant: 'icon', state: 'default', render: () => <Hug><Badge label="Muted" tone="warning" look="tint" renderIcon={(color, size) => <Bell size={size} color={color} />} /></Hug> },
  { file: `${F}Badge.tsx`, component: 'Badge', variant: 'outline', state: 'dashed', render: () => <Hug><Badge label="Approximate" look="outline" dashed /></Hug> },
]

const pills: readonly GalleryEntry[] = [
  {
    file: `${F}StatusPill.tsx`, component: 'StatusPill', variant: 'status', state: 'all',
    render: () => <View style={styles.wrap}>{STATUS_KINDS.map((s) => <StatusPill key={s} status={s} />)}</View>,
  },
  { file: `${F}StatusPill.tsx`, component: 'StatusPill', variant: 'small', state: 'custom-label', render: () => <Hug><StatusPill status="online" size="sm" label="3 nodes up" /></Hug> },
  { file: `${F}MediaBadge.tsx`, component: 'MediaBadge', variant: 'static', state: 'default', render: () => <Hug><MediaBadge label="00:42" /></Hug> },
  { file: `${F}MediaBadge.tsx`, component: 'MediaBadge', variant: 'static', state: 'live', render: () => <Hug><MediaBadge label="Live" tone="live" /></Hug> },
  { file: `${F}MediaBadge.tsx`, component: 'MediaBadge', variant: 'button', state: 'default', render: () => <Hug><MediaBadge label="Save" icon={Download} onPress={noop} /></Hug> },
  { file: `${F}MediaBadge.tsx`, component: 'MediaBadge', variant: 'button', state: 'active', render: () => <Hug><MediaBadge label="Starred" icon={Star} active onPress={noop} /></Hug> },
]

const chips: readonly GalleryEntry[] = [
  { file: `${F}FilterChip.tsx`, component: 'FilterChip', variant: 'facet', state: 'default', render: () => <Hug><FilterChip label="Cameras" active={false} menu onPress={noop} /></Hug> },
  { file: `${F}FilterChip.tsx`, component: 'FilterChip', variant: 'facet', state: 'active', render: () => <Hug><FilterChip label="Cameras" count={3} active menu onPress={noop} /></Hug> },
  { file: `${F}FilterChip.tsx`, component: 'FilterChip', variant: 'facet', state: 'disabled', render: () => <Hug><FilterChip label="Reset" active={false} disabled onPress={noop} /></Hug> },
  { file: `${F}FilterChip.tsx`, component: 'FilterChip', variant: 'glass', state: 'default', render: () => <Hug><FilterChip look="glass" label="Cameras" active={false} menu onPress={noop} /></Hug> },
  { file: `${F}FilterChip.tsx`, component: 'FilterChip', variant: 'glass', state: 'active', render: () => <Hug><FilterChip look="glass" label="Cameras" count={3} active menu onPress={noop} /></Hug> },
  { file: `${F}FilterChip.tsx`, component: 'FilterChip', variant: 'answer', state: 'active', render: () => <Hug><FilterChip label="Types" value="All" active onPress={noop} /></Hug> },
  {
    file: `${F}FilterChips.tsx`, component: 'FilterChips', variant: 'multi', state: 'default',
    render: () => (
      <FilterChips
        options={[{ id: 'online', label: 'Online' }, { id: 'failed', label: 'Failed' }, { id: 'off', label: 'Disabled', disabled: true }]}
        selected={['online']}
        onChange={noop}
      />
    ),
  },
  {
    file: `${F}FilterChips.tsx`, component: 'FilterChips', variant: 'leading', state: 'default',
    render: () => <FilterChips options={[{ id: 'home', label: 'Home', leading: <Face /> }, { id: 'garden', label: 'Garden' }]} selected={['garden']} onChange={noop} />,
  },
  {
    file: `${F}FilterChips.tsx`, component: 'FilterChips', variant: 'single', state: 'empty',
    render: () => <FilterChips options={[{ id: 'hub', label: 'Hub' }, { id: 'agent', label: 'Agents' }]} selected={[]} onChange={noop} mode="single" />,
  },
  {
    file: `${F}ChipMultiselect.tsx`, component: 'ChipMultiselect', variant: 'options', state: 'default',
    render: () => (
      <ChipMultiselect
        options={[{ value: 'person', label: 'Person' }, { value: 'vehicle', label: 'Vehicle' }, { value: 'pet', label: 'Pet', disabled: true }]}
        selected={['person']}
        onToggle={noop}
      />
    ),
  },
  {
    file: `${F}ChipMultiselect.tsx`, component: 'ChipMultiselect', variant: 'options', state: 'disabled',
    render: () => <ChipMultiselect options={[{ value: 'person', label: 'Person' }, { value: 'vehicle', label: 'Vehicle' }]} selected={[]} onToggle={noop} disabled />,
  },
]

const glass: readonly GalleryEntry[] = [
  { file: `${F}GlassButton.tsx`, component: 'GlassButton', variant: 'round', state: 'default', render: () => <Hug><GlassButton icon={Bell} label="Notifications" onPress={noop} /></Hug> },
  { file: `${F}GlassButton.tsx`, component: 'GlassButton', variant: 'round', state: 'active', render: () => <Hug><GlassButton icon={Bell} label="Notifications" active onPress={noop} /></Hug> },
  { file: `${F}GlassButton.tsx`, component: 'GlassButton', variant: 'round', state: 'disabled', render: () => <Hug><GlassButton icon={Bell} label="Notifications" disabled onPress={noop} /></Hug> },
  { file: `${F}MenuRow.tsx`, component: 'MenuRow', variant: 'default', state: 'default', render: () => <Hug><MenuRow icon={Download} label="Download" onPress={noop} /></Hug> },
  { file: `${F}MenuRow.tsx`, component: 'MenuRow', variant: 'default', state: 'selected', render: () => <Hug><MenuRow icon={Star} label="Starred" selected onPress={noop} /></Hug> },
  { file: `${F}MenuRow.tsx`, component: 'MenuRow', variant: 'destructive', state: 'default', render: () => <Hug><MenuRow icon={Bell} label="Delete" destructive onPress={noop} /></Hug> },
  { file: `${F}MenuRow.tsx`, component: 'MenuRow', variant: 'default', state: 'disabled', render: () => <Hug><MenuRow icon={Download} label="Download" disabled onPress={noop} /></Hug> },
]

export const ACTION_ENTRIES: readonly GalleryEntry[] = [...buttons, ...badges, ...pills, ...chips, ...glass]

const styles = StyleSheet.create({
  face: { width: 16, height: 16, borderRadius: RADIUS.pill },
  hug: { alignSelf: 'flex-start' }, wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md } })
