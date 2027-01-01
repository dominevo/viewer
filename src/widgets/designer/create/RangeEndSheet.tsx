import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { DeviceValueOption } from '@dominevo/types'

import { DeviceValueField } from '../../../components/device-value-picker/DeviceValueField.js'
import { Button } from '../../../components/ui/Button.js'
import { SegmentedControl } from '../../../components/ui/SegmentedControl.js'
import { SheetHeader } from '../../../components/ui/SheetHeader.js'
import { KeyboardAwareScrollView } from '../../../components/ui/KeyboardInset.js'
import { SheetModal } from '../../../components/ui/SheetModal.js'
import { TextField } from '../../../components/ui/TextField.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../../theme/tokens.js'
import { RANGE_END_REQUIRES, endsAreFiltered, fittingEnds } from '../value-fit.js'
import { bindingOf, pickedOf, type DraftRangeEnd } from '../widget-draft.js'

export type EditableEnd = Exclude<DraftRangeEnd, { readonly kind: 'today' }>

export interface RangeEndSheetProps {
  readonly visible: boolean
  readonly title: string
  /** Never today's: that end is not edited here (`RangeSections`). */
  readonly end: EditableEnd
  /** The gauge's own value: a device end must measure the same quantity. */
  readonly main: DeviceValueOption | undefined
  /** The unit the fixed number is typed in. */
  readonly suffix?: string
  readonly error?: string
  readonly onChange: (end: EditableEnd) => void
  readonly onClose: () => void
}

/**
 * One end of a gauge, or one threshold of its zones: a fixed number, or the live value of a device. Only numeric values
 * of the same quantity as the gauge are offered. The edit lands in the form's draft; Save writes it.
 */
export function RangeEndSheet({ visible, title, end, main, suffix, error, onChange, onClose }: RangeEndSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  // Flipping the source keeps what was typed and what was picked, so flipping back loses nothing.
  const [typed, setTyped] = React.useState(end.kind === 'fixed' ? end.text : '')
  const [picked, setPicked] = React.useState(end.kind === 'device' ? end.binding : null)
  return (
    <SheetModal
      visible={visible}
      onClose={onClose}
      dialogLabel={title}
      testID="range-end-sheet"
      sheetStyle={[styles.sheet, { backgroundColor: colors.backgroundElevated, paddingBottom: insets.bottom + SPACING.xl }]}
    >
      <SheetHeader title={title} onClose={onClose} />
      <KeyboardAwareScrollView style={styles.scroll} contentContainerStyle={styles.body}>
        <SegmentedControl
          options={[
            { value: 'fixed', label: t('v2.widgets.create.end.fixed') },
            { value: 'device', label: t('v2.widgets.create.end.device') },
          ]}
          value={end.kind}
          onChange={(kind) => onChange(kind === 'fixed' ? { kind: 'fixed', text: typed } : { kind: 'device', binding: picked })}
        />
        {end.kind === 'fixed' ? (
          <TextField
            label={title}
            value={end.text}
            onChangeText={(text) => {
              setTyped(text)
              onChange({ kind: 'fixed', text })
            }}
            keyboardType="numbers-and-punctuation"
            {...(suffix !== undefined ? { suffix } : {})}
            {...(error !== undefined ? { error } : {})}
            testID="range-end-number"
          />
        ) : (
          <View style={styles.device}>
            <DeviceValueField
              kind="value"
              multiple={false}
              requires={RANGE_END_REQUIRES}
              fitItems={(items) => fittingEnds(main, items)}
              title={title}
              emptyLabel={t('v2.widgets.create.end.noDevice')}
              value={end.binding === null ? [] : [pickedOf(end.binding)]}
              onChange={(next) => {
                const value = next[next.length - 1]
                const binding = value === undefined ? null : bindingOf(value)
                setPicked(binding)
                onChange({ kind: 'device', binding })
              }}
              testID="range-end-device"
            />
            {endsAreFiltered(main) ? <Text style={[styles.note, { color: colors.foregroundSubtle }]}>{t('v2.widgets.create.end.otherQuantity')}</Text> : null}
            {error === undefined ? null : <Text style={[styles.error, { color: colors.danger }]}>{error}</Text>}
          </View>
        )}
        <Button label={t('v2.widgets.create.end.done')} onPress={onClose} testID="range-end-done" />
      </KeyboardAwareScrollView>
    </SheetModal>
  )
}

const styles = StyleSheet.create({
  // The card owns the side padding, so the title, the fields and the button share one edge.
  sheet: { paddingHorizontal: SPACING.xl, paddingTop: SPACING.xl, gap: SPACING.lg, borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { gap: SPACING.lg },
  device: { gap: SPACING.sm },
  error: { fontSize: TYPOGRAPHY.size.sm },
  note: { fontSize: TYPOGRAPHY.size.sm },
})
