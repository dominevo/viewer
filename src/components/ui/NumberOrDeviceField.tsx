import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { useTheme } from '../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { DeviceValueField } from '../device-value-picker/DeviceValueField.js'
import type { PickedValue } from '../device-value-picker/device-value-picker-model.js'
import { SegmentedControl } from './SegmentedControl.js'
import { TextField } from './TextField.js'

/** A number as typed, or one value of a device. */
export type NumberOrDeviceValue =
  | { readonly kind: 'number'; readonly text: string }
  | { readonly kind: 'device'; readonly picked: PickedValue | null }

export interface NumberOrDeviceFieldProps {
  readonly label: string
  readonly value: NumberOrDeviceValue
  readonly onChange: (next: NumberOrDeviceValue) => void
  /** Text after the typed number (the unit it is in). */
  readonly numberSuffix?: string
  /** What is wrong with the typed number, or with the missing device value. */
  readonly error?: string
  readonly testID?: string
}

/**
 * NumberOrDeviceField — one setting that is either a fixed number or the live value of a device (a gauge's minimum, a
 * tank's capacity read from the tank). A segmented switch picks the source; the typed number keeps its text and the
 * device pick keeps its value while the other source is showing, so flipping back loses nothing.
 */
export function NumberOrDeviceField({
  label,
  value,
  onChange,
  numberSuffix,
  error,
  testID,
}: NumberOrDeviceFieldProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [number, setNumber] = React.useState(value.kind === 'number' ? value.text : '')
  const [device, setDevice] = React.useState<PickedValue | null>(value.kind === 'device' ? value.picked : null)
  const kind = value.kind

  return (
    <View style={styles.root} testID={testID}>
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      <SegmentedControl
        options={[
          { value: 'number', label: t('v2.numberOrDevice.number') },
          { value: 'device', label: t('v2.numberOrDevice.device') },
        ]}
        value={kind}
        onChange={(next) => onChange(next === 'number' ? { kind: 'number', text: number } : { kind: 'device', picked: device })}
      />
      {value.kind === 'number' ? (
        <TextField
          label={label}
          value={value.text}
          onChangeText={(text) => {
            setNumber(text)
            onChange({ kind: 'number', text })
          }}
          keyboardType="numbers-and-punctuation"
          {...(numberSuffix !== undefined ? { suffix: numberSuffix } : {})}
          {...(error !== undefined ? { error } : {})}
        />
      ) : (
        <View style={styles.device}>
          <DeviceValueField
            kind="value"
            multiple={false}
            title={label}
            emptyLabel={t('v2.numberOrDevice.noDevice')}
            value={value.picked === null ? [] : [value.picked]}
            onChange={(next) => {
              const picked = next[next.length - 1] ?? null
              setDevice(picked)
              onChange({ kind: 'device', picked })
            }}
          />
          {error !== undefined ? <Text style={[styles.error, { color: colors.danger }]}>{error}</Text> : null}
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: SPACING.md },
  label: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  device: { gap: SPACING.sm },
  error: { fontSize: TYPOGRAPHY.size.sm },
})
