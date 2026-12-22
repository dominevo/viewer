/**
 * The look of a device whose state is UNKNOWN (planning#1465): bound and
 * answered, but with no value — not offline, not still loading.
 *
 * The rule, for every device with a state: an unknown state keeps its commands
 * in BOTH directions and nothing is toggled from an assumed value. Unknown is
 * never drawn as off / closed / locked, so neither button is drawn active, and
 * each one sends its explicit value. A known state draws exactly as before.
 *
 * Two forms, the two the row already uses: segments of the device's
 * `IconButtonGroup`, and a pair of pills.
 */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Power, PowerOff } from '../../../lib/icons.js'
import { SPACING } from '../../../theme/tokens.js'
import { IconButton, PillButton, type ControlHaptic } from './control-atoms.js'

export interface UnknownOnOffProps {
  /** Sends `on: true` (or the cap's equivalent) — never derived from a state. */
  readonly onOn: () => void
  /** Sends `on: false`. */
  readonly onOff: () => void
  readonly disabled: boolean
  /** Replaces "On" (an accessibility label naming the setting, e.g. "On motion"). */
  readonly onLabel?: string
  readonly offLabel?: string
  readonly haptic?: ControlHaptic
}

/** The two segments of an `IconButtonGroup`: On and Off, neither active. */
export function UnknownOnOffSegments({ onOn, onOff, disabled, onLabel, offLabel, haptic }: UnknownOnOffProps): React.JSX.Element {
  const { t } = useTranslation()
  return (
    <>
      <IconButton icon={Power} label={onLabel ?? t('v2.accessories.on')} disabled={disabled} haptic={haptic} onPress={onOn} />
      <IconButton icon={PowerOff} label={offLabel ?? t('v2.accessories.off')} disabled={disabled} haptic={haptic} onPress={onOff} />
    </>
  )
}

/** The pill form: an On pill and an Off pill, neither filled. */
export function UnknownOnOffPills({ onOn, onOff, disabled, onLabel, offLabel, haptic }: UnknownOnOffProps): React.JSX.Element {
  const { t } = useTranslation()
  return (
    <View style={styles.pair}>
      <PillButton label={onLabel ?? t('v2.accessories.on')} icon={Power} disabled={disabled} haptic={haptic} onPress={onOn} />
      <PillButton label={offLabel ?? t('v2.accessories.off')} icon={PowerOff} disabled={disabled} haptic={haptic} onPress={onOff} />
    </View>
  )
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
})
