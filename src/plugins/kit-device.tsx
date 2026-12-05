/**
 * kit-device — `DeviceControls` and `DeviceEvents`, the device detail a plugin sheet shows for a
 * device id (planning#949). Both wrap what the viewer already draws:
 *
 *  - `DeviceControls` is the camera accessory panel's own row (`AccessoryRow`: the hub's hero row
 *    model with its value and its control, or the registry control when the hub has no model) for
 *    one device. No second control UI.
 *  - `DeviceEvents` lists `deviceTransitions.listTransitions` — who commanded the device and what
 *    it changed on its own — in the kit's own `DataListRow`.
 *
 * Both are read-only about the app's local state: nothing here writes the accessory prefs.
 */
import React, { useCallback, useMemo } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { AccessoryRow } from '../components/camera/accessory-panel/AccessoryRow.js'
import { DataListRow } from '../components/ui/DataListRow.js'
import { SkeletonBox } from '../components/ui/SkeletonBox.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { capQuery } from '../data/cap-query.js'
import { EMPTY_ROLE_ICONS, useRoleIconDefaults } from '../data/use-role-display-defaults.js'
import { useLocalAccessories } from '../accessories/use-local-accessories.js'
import { rowModelFor } from '../hero/hero-view.js'
import { useHeroRowModels } from '../hero/use-hero.js'
import { useCanActuate } from '../hooks/use-user-scope.js'
import { useDateLocale } from '../lib/date-locale.js'
import { log } from '../lib/logger.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { singleDeviceRow } from './device-controls-model.js'
import { parseDeviceEvents, type DeviceEventRow } from './device-events-model.js'

const EVENTS_DEFAULT_LIMIT = 20
const EVENTS_MAX_LIMIT = 100
// What the operator watches after pressing something: a short cadence, paired with its own staleTime.
const EVENTS_REFRESH_MS = 30_000

export interface DeviceControlsProps {
  readonly deviceId: number
}

export interface DeviceEventsProps {
  readonly deviceId: number
  /** How many recent events to show (default 20, at most 100). */
  readonly limit?: number
}

function Note({ text }: { readonly text: string }): React.JSX.Element {
  const { colors } = useTheme()
  return <Text style={[styles.note, { color: colors.foregroundSubtle }]}>{text}</Text>
}

/** The device's state and its controls: the accessory panel row, for one device id. */
export function DeviceControls({ deviceId }: DeviceControlsProps): React.JSX.Element {
  const { t } = useTranslation()
  const ids = useMemo(() => [deviceId], [deviceId])
  const device = useLocalAccessories(ids)
  const roleIcons = useRoleIconDefaults()
  const canActuate = useCanActuate()
  const models = useHeroRowModels(ids, canActuate)
  const noop = useCallback((): void => undefined, [])
  const found = device.data?.find((d) => d.id === deviceId)

  if (device.isError) return <Note text={t('v2.kitDevice.controlsUnavailable')} />
  if (found === undefined) {
    // Not yet answered is not "no such device": a skeleton until the hub has said.
    return device.isPending ? <SkeletonBox style={styles.skeleton} /> : <Note text={t('v2.kitDevice.controlsUnavailable')} />
  }
  const row = singleDeviceRow(found, roleIcons.data ?? EMPTY_ROLE_ICONS)
  return (
    <View testID={`kit-device-controls-${deviceId}`}>
      <AccessoryRow
        row={row}
        editing={false}
        first
        last
        onRename={noop}
        onPickIcon={noop}
        onMove={noop}
        onToggleHidden={noop}
        onRemove={noop}
        // The sheet IS the detail: opening it again would only navigate away from the plugin.
        onOpenDetails={noop}
        model={rowModelFor(models.data?.byId, deviceId)}
      />
    </View>
  )
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return EVENTS_DEFAULT_LIMIT
  return Math.min(EVENTS_MAX_LIMIT, Math.max(1, Math.floor(limit)))
}

/** The device's recent events: commands sent to it and changes it made, newest first. */
export function DeviceEvents({ deviceId, limit }: DeviceEventsProps): React.JSX.Element {
  const { t } = useTranslation()
  const locale = useDateLocale()
  const { controller, state } = useConnection()
  const count = clampLimit(limit)
  const events = useQuery({
    queryKey: ['plugin', 'kit-device-events', deviceId, count],
    enabled: state === 'connected',
    staleTime: EVENTS_REFRESH_MS,
    refetchInterval: EVENTS_REFRESH_MS,
    queryFn: async () => {
      const system = controller.getSystem()
      if (!system) throw new Error('not connected')
      const raw: unknown = await capQuery(system.trpcClient as Record<string, unknown>, 'deviceTransitions', 'listTransitions', { deviceId, limit: count }, { rethrow: true })
      const page = parseDeviceEvents(raw)
      if (page === null) {
        log.warn('plugin:device-events', 'listTransitions answer unreadable', { tags: { deviceId } })
        throw new Error('device events unreadable')
      }
      return page
    },
  })

  if (events.isError) return <Note text={t('v2.kitDevice.eventsUnavailable')} />
  if (events.data === undefined) return <SkeletonBox style={styles.skeleton} />
  if (events.data.rows.length === 0) return <Note text={t('v2.kitDevice.eventsEmpty')} />
  return (
    <View testID={`kit-device-events-${deviceId}`}>
      {events.data.rows.map((row) => (
        <DataListRow
          key={row.id}
          title={row.what}
          subtitle={actorText(t, row)}
          values={valuesOf(row, locale)}
          status={row.tone}
          statusLabel={toneText(t, row.tone)}
        />
      ))}
    </View>
  )
}

type Translate = (key: string, vars?: Record<string, string>) => string

function toneText(t: Translate, tone: DeviceEventRow['tone']): string {
  switch (tone) {
    case 'danger':
      return t('v2.kitDevice.toneFailed')
    case 'success':
      return t('v2.kitDevice.toneDone')
    default:
      return t('v2.kitDevice.toneChange')
  }
}

function actorText(t: Translate, row: DeviceEventRow): string {
  const vars = { name: row.actorName ?? '' }
  switch (row.actorKind) {
    case 'user':
      return t('v2.kitDevice.actorUser', vars)
    case 'addon':
      return t('v2.kitDevice.actorAddon', vars)
    case 'action':
      return t('v2.kitDevice.actorAction', vars)
    case 'scheduler':
      return t('v2.kitDevice.actorScheduler', vars)
    case 'composition':
      return t('v2.kitDevice.actorComposition')
    case 'node':
      return t('v2.kitDevice.actorNode')
    case 'device':
      return t('v2.kitDevice.actorDevice')
    default:
      return t('v2.kitDevice.actorUnknown')
  }
}

function valuesOf(row: DeviceEventRow, locale: string): readonly string[] {
  const when = new Date(row.at).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })
  return row.from === null || row.to === null ? [when] : [`${row.from} > ${row.to}`, when]
}

const styles = StyleSheet.create({
  note: { fontSize: TYPOGRAPHY.size.md, paddingVertical: SPACING.md },
  skeleton: { height: 56, width: '100%' },
})
