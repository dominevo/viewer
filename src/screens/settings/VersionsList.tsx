/**
 * Settings → About → Versions (planning#1229): every component with its installed and available
 * version and its state. A wide screen draws columns (component / installed / available / state) with
 * the row's actions at the end; a phone draws compact rows and puts the actions in a ⋯ sheet.
 *
 * `NativeVersionsList` feeds the viewer-bundle row from expo-updates; anywhere else (web, the desktop
 * shell) `VersionsList` is given no bundle and shows the app row read-only: there is no viewer-OTA
 * channel to ask there.
 */
import React, { useState } from 'react'
import { Pressable, Text, View, useWindowDimensions } from 'react-native'
import { useTranslation } from 'react-i18next'
import * as Updates from 'expo-updates'

import { WIDE_TABLE_MIN_WIDTH } from '../../components/ui/data-list-table-model.js'
import { Badge } from '../../components/ui/Badge.js'
import { type BadgeTone } from '../../components/ui/badge-colors.js'
import { Button } from '../../components/ui/Button.js'
import { MenuRow } from '../../components/ui/MenuRow.js'
import { PickerSheet, PickerSheetButton } from '../../components/ui/PickerSheet.js'
import { ProgressStrip } from '../../components/ui/ProgressStrip.js'
import { Section } from '../../components/ui/Section.js'
import { reloadRuntimeForUpdate } from '../../lib/reload-runtime.js'
import { Check, Download, HelpCircle, MoreHorizontal, Power, RefreshCw, TriangleAlert, X } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING } from '../../theme/tokens.js'
import { UNKNOWN_VERSION } from '../../apps/app-versions.js'
import { actionDisabled, bundleActions, bundleAvailable, type RowAction, type RowState, type VersionRowModel } from './version-list-model.js'
import { bundleState, checkNow, redownload, restartNow, type ActionOutcome, type BundleState, type UpdatesCalls } from './update-state.js'
import { shown } from './VersionSections.js'

const CALLS: UpdatesCalls = {
  checkForUpdateAsync: () => Updates.checkForUpdateAsync(),
  fetchUpdateAsync: () => Updates.fetchUpdateAsync(),
  reload: () => reloadRuntimeForUpdate('about-versions'),
}

interface StateLook {
  readonly tone: BadgeTone
  readonly key: string
  readonly Icon: typeof Check
}

const LOOKS: Readonly<Record<Exclude<RowState['kind'], 'none'>, StateLook>> = {
  upToDate: { tone: 'success', key: 'v2.versions.state.upToDate', Icon: Check },
  checking: { tone: 'neutral', key: 'v2.versions.state.checking', Icon: RefreshCw },
  downloading: { tone: 'info', key: 'v2.versions.state.downloading', Icon: Download },
  restart: { tone: 'primary', key: 'v2.versions.state.restart', Icon: Power },
  available: { tone: 'info', key: 'v2.versions.state.available', Icon: Download },
  storeNewer: { tone: 'warning', key: 'v2.versions.state.storeNewer', Icon: Download },
  failed: { tone: 'warning', key: 'v2.versions.state.failed', Icon: TriangleAlert },
  disabled: { tone: 'neutral', key: 'v2.versions.state.disabled', Icon: HelpCircle },
  unknown: { tone: 'neutral', key: 'v2.versions.state.unknown', Icon: HelpCircle },
}

const ACTION_KEY: Readonly<Record<RowAction, string>> = {
  check: 'v2.versions.action.check',
  redownload: 'v2.versions.action.redownload',
  restart: 'v2.versions.action.restart',
}

function StateCell({ state }: { readonly state: RowState }): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  if (state.kind === 'none') return null
  const look = LOOKS[state.kind]
  const label = state.kind === 'downloading' && state.progress !== null ? t('v2.versions.state.downloadingPct', { pct: Math.round(state.progress * 100) }) : t(look.key)
  return (
    <View style={{ gap: SPACING.sm, alignItems: 'flex-start' }}>
      <Badge label={label} tone={look.tone} renderIcon={(color, size) => <look.Icon size={size} color={color} />} />
      {state.kind === 'downloading' && state.progress !== null ? (
        <ProgressStrip progress={{ kind: 'known', fraction: state.progress }} width={140} color={colors.primary} trackColor={colors.borderSubtle} height={4} />
      ) : null}
      {state.kind === 'failed' && state.reason !== null ? (
        <Text style={{ color: colors.warning, fontSize: 12 }}>{state.reason}</Text>
      ) : null}
    </View>
  )
}

export interface VersionsListProps {
  readonly rows: readonly VersionRowModel[]
  /** A row's action: only the viewer-bundle row has any. */
  readonly onAction: (rowId: string, action: RowAction) => void
  readonly busyRow: string | null
  /** The catalog of hosted apps has not answered: say so under the rows, never an empty list. */
  readonly appsStatus: 'answered' | 'pending' | 'unknown'
}

export function VersionsList({ rows, onAction, busyRow, appsStatus }: VersionsListProps): React.JSX.Element {
  const { t } = useTranslation()
  const { width } = useWindowDimensions()
  const wide = width >= WIDE_TABLE_MIN_WIDTH
  // No row reports a state (the web build): the Available and State columns would be empty headers.
  const status = rows.some((row) => row.state.kind !== 'none')
  const [menuRow, setMenuRow] = useState<string | null>(null)
  const menu = rows.find((r) => r.id === menuRow) ?? null
  return (
    <Section title={t('v2.versions.title')} testID="about-apps">
      {wide ? <ColumnHeader status={status} /> : null}
      {rows.map((row, index) => (
        <Row key={row.id} row={row} wide={wide} status={status} last={index === rows.length - 1 && appsStatus === 'answered'} busy={busyRow === row.id} onAction={onAction} onMenu={() => setMenuRow(row.id)} />
      ))}
      {appsStatus === 'answered' ? null : (
        <View style={{ padding: SPACING.xl }}>
          <LoadingNote status={appsStatus} />
        </View>
      )}
      {menu === null ? null : (
        <PickerSheet
          title={menu.label}
          subtitle={menu.sub}
          onClose={() => setMenuRow(null)}
          testID="version-actions-sheet"
          headerRight={
            <PickerSheetButton label={t('v2.common.close')} onPress={() => setMenuRow(null)}>
              <X size={18} />
            </PickerSheetButton>
          }
        >
          {menu.actions.map((action) => (
            <MenuRow
              key={action}
              testID={`version-action-${action}`}
              icon={action === 'check' ? RefreshCw : action === 'restart' ? Power : Download}
              label={t(ACTION_KEY[action])}
              disabled={actionDisabled(action, menu.state, busyRow === menu.id)}
              onPress={() => {
                setMenuRow(null)
                onAction(menu.id, action)
              }}
            />
          ))}
        </PickerSheet>
      )}
    </Section>
  )
}

function LoadingNote({ status }: { readonly status: 'pending' | 'unknown' | 'answered' }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return <Text style={{ color: colors.foregroundSubtle, fontSize: 13 }}>{t(status === 'pending' ? 'v2.apps.loading' : 'v2.apps.unavailable')}</Text>
}

const COLUMN = { installed: 110, available: 110, state: 190 } as const

function ColumnHeader({ status }: { readonly status: boolean }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const style = { color: colors.foregroundSubtle, fontSize: 12, fontWeight: '600' } as const
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.lg, paddingHorizontal: SPACING.xl, paddingTop: SPACING.lg, paddingBottom: SPACING.md }}>
      <Text style={[style, { flex: 1 }]}>{t('v2.versions.column.component')}</Text>
      <Text style={[style, { width: COLUMN.installed }]}>{t('v2.versions.column.installed')}</Text>
      {status ? <Text style={[style, { width: COLUMN.available }]}>{t('v2.versions.column.available')}</Text> : null}
      {status ? <Text style={[style, { width: COLUMN.state }]}>{t('v2.versions.column.state')}</Text> : null}
      <View style={{ width: 150 }} />
    </View>
  )
}

interface RowProps {
  readonly row: VersionRowModel
  readonly wide: boolean
  /** The Available and State columns exist (some row reports a state). */
  readonly status: boolean
  readonly last: boolean
  readonly busy: boolean
  readonly onAction: (rowId: string, action: RowAction) => void
  readonly onMenu: () => void
}

function Row({ row, wide, status, last, busy, onAction, onMenu }: RowProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const installed = shown(row.installed, t)
  // A row that reports no state has no "available" either (a hosted app is as new as its addon).
  const reportsAvailable = row.state.kind !== 'none'
  const available = reportsAvailable ? shown(row.available, t) : ''
  const frame = {
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.lg,
    borderBottomWidth: last ? 0 : 1,
    borderBottomColor: colors.borderSubtle,
  } as const
  const name = (
    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
      <Text style={{ color: colors.foreground, fontSize: 15, fontWeight: '600' }} numberOfLines={1}>{row.label}</Text>
      <Text style={{ color: colors.foregroundSubtle, fontSize: 12 }} numberOfLines={1}>{row.sub}</Text>
    </View>
  )
  const body = wide ? (
    <View style={[frame, { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.lg }]}>
      {name}
      <Text style={{ width: COLUMN.installed, color: colors.foreground, fontSize: 14 }}>{installed}</Text>
      {status ? <Text style={{ width: COLUMN.available, color: colors.foreground, fontSize: 14 }}>{available}</Text> : null}
      {status ? <View style={{ width: COLUMN.state }}><StateCell state={row.state} /></View> : null}
      <View style={{ width: 150, gap: SPACING.md, alignItems: 'stretch' }}>
        {row.actions.map((action) => (
          <Button key={action} testID={`version-action-${row.id}-${action}`} label={t(ACTION_KEY[action])} kind={action === 'restart' ? 'primary' : 'secondary'} busy={busy && action !== 'restart'} disabled={actionDisabled(action, row.state, busy)} onPress={() => onAction(row.id, action)} />
        ))}
      </View>
    </View>
  ) : (
    <View style={[frame, { gap: SPACING.md }]}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.lg }}>
        {name}
        <StateCell state={row.state} />
        {row.actions.length === 0 ? null : (
          <Pressable testID={`version-menu-${row.id}`} accessibilityRole="button" accessibilityLabel={t('v2.versions.actions', { name: row.label })} hitSlop={10} onPress={onMenu} style={{ padding: SPACING.sm, borderRadius: RADIUS.md }}>
            <MoreHorizontal size={18} color={colors.foregroundMuted} />
          </Pressable>
        )}
      </View>
      <Text style={{ color: colors.foregroundMuted, fontSize: 13 }}>
        {!reportsAvailable || row.available === UNKNOWN_VERSION || row.available === row.installed ? installed : `${installed} → ${available}`}
      </Text>
    </View>
  )
  return row.onOpen === undefined ? (
    <View testID={`about-app-${row.id}`}>{body}</View>
  ) : (
    <Pressable testID={`about-app-${row.id}`} accessibilityRole="button" onPress={row.onOpen}>{body}</Pressable>
  )
}

/** The bundle row's state and actions, from expo-updates; `rows` is built with them. */
export function useBundleControl(installed: string): {
  readonly state: BundleState
  readonly actions: readonly RowAction[]
  readonly available: string
  readonly busy: boolean
  readonly run: (action: RowAction) => void
} {
  const status = Updates.useUpdates()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<ActionOutcome | null>(null)
  const flagsState = bundleState({
    isEnabled: Updates.isEnabled,
    isChecking: status.isChecking,
    isDownloading: status.isDownloading,
    isUpdatePending: status.isUpdatePending,
    isUpdateAvailable: status.isUpdateAvailable,
    downloadProgress: status.downloadProgress,
    checkError: status.checkError,
    downloadError: status.downloadError,
  })
  // An action that failed before expo-updates recorded an error (a restart that threw) is still told.
  const state: BundleState = (flagsState.kind === 'upToDate' || flagsState.kind === 'restart') && failure?.kind === 'failed' ? { kind: 'failed', reason: failure.reason } : flagsState
  const run = (action: RowAction): void => {
    setFailure(null)
    if (action === 'restart') {
      void restartNow(CALLS).then(setFailure)
      return
    }
    setBusy(true)
    void (action === 'check' ? checkNow(CALLS) : redownload(CALLS)).then((out) => {
      setFailure(out)
      setBusy(false)
    })
  }
  return { state, actions: bundleActions(state), available: bundleAvailable(installed, state), busy, run }
}
