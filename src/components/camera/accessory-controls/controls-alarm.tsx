/**
 * The alarm panel's inline control: one Arm button per mode, Disarm, and a
 * refused arm that STAYS on screen with what is open (D630).
 *
 * The decisions are `alarm-control-model.ts`; this file only wires them.
 *
 *  - The Notification Center's panel, for a confirmed admin, arms through the
 *    `nc.*` bridge. A refusal comes back as a RESULT with an id, rendered as
 *    "Not armed — open: …" plus Arm anyway bound to exactly that id. A new
 *    refusal replaces it; a rejected Arm anyway (stale / expired / used /
 *    forgotten) says why, and an arm that excluded open devices names them —
 *    as the admin UI's Alarm tab does.
 *  - Every other panel, and every non-admin, arms through the device cap. A
 *    refusal there is a thrown error, shown inline in our own words when it
 *    can be read, else as the hub worded it; Arm anyway reaches them through
 *    the refusal notification's own button.
 *  - Disarm never waits on a read: until the nc path is decided it goes
 *    through the cap, which ends in the same `panel.disarm()`.
 *
 * One press at a time PER SIDE: a second arm tap while an arm is in flight is
 * dropped (`armInFlight`), so a double tap on Arm anyway cannot turn an
 * `armed` into a displayed `rejected: used`. Disarm has its own lock and its
 * own cap runner, so an arm stuck in flight never blocks it (N2), and neither
 * does a status read that has not answered (N1): pending renders as unknown.
 */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { House, Luggage, Moon, Plane, Shield, ShieldOff, type LucideIcon } from '../../../lib/icons.js'
import { SPACING } from '../../../theme/tokens.js'
import { alarmModeGlyph, type AlarmModeGlyph } from './alarm-control-model.js'
import { AlarmNotes } from './AlarmNotes.js'
import { ControlSpinner, IconButton } from './control-atoms.js'
import { IconButtonGroup } from '../../ui/IconButtonGroup.js'
import type { GroupExtras } from './group-extras.js'
import { useAlarmCommands } from './use-alarm-commands.js'

export interface AlarmControlProps {
  readonly deviceId: number
  /** False when the accessory is offline — controls render disabled. */
  readonly online: boolean
  /** The row's "On motion", drawn inside the mode group. */
  readonly extras?: GroupExtras
}

const GLYPH_ICONS: Readonly<Record<AlarmModeGlyph, LucideIcon>> = {
  house: House,
  plane: Plane,
  moon: Moon,
  luggage: Luggage,
  shield: Shield,
}

export function AlarmControl({ deviceId, online, extras }: AlarmControlProps) {
  const { t } = useTranslation()
  const panel = useAlarmCommands(deviceId, online)
  const { model, loading, armBusy, disarmBusy } = panel
  const { state } = model

  return (
    <View style={styles.column}>
      <View style={[styles.cluster, styles.wrapCluster]}>
        {loading ? <ControlSpinner /> : null}
        <IconButtonGroup>
          {model.modes.map((mode) => (
            <IconButton
              key={mode}
              label={t(`v2.accessories.armMode.${mode}`, { defaultValue: mode })}
              icon={GLYPH_ICONS[alarmModeGlyph(mode)]}
              active={state === `armed_${mode}`}
              disabled={!online || armBusy || !model.canArm}
              haptic="action"
              onPress={() => void panel.arm(mode)}
            />
          ))}
          <IconButton
            label={t('v2.accessories.disarm')}
            icon={ShieldOff}
            // Drawn "at rest" only on a panel KNOWN to be disarmed.
            active={state === 'disarmed'}
            disabled={!online || disarmBusy || !model.canDisarm}
            haptic="action"
            onPress={() => void panel.disarm()}
          />
          {extras?.items}
        </IconButtonGroup>
        {extras?.after}
      </View>
      <AlarmNotes panel={panel} online={online} onArmAnyway={(_label, refusalId) => panel.armAnyway(refusalId)} />
    </View>
  )
}

const styles = StyleSheet.create({
  column: { alignItems: 'flex-end', gap: SPACING.xs, flexShrink: 1 },
  cluster: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  wrapCluster: { flexWrap: 'wrap', justifyContent: 'flex-end' },
})
