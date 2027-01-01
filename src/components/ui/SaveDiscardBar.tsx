import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { Button } from './Button.js'
import { SaveBarEntry, useSaveSlot } from './save-slot.js'

export interface SaveDiscardBarProps {
  readonly onSave: () => void
  readonly onDiscard: () => void
  /** A line before the buttons (what is pending); the buttons fill the bar without it. */
  readonly message?: string
  /** Nothing to save: both buttons rest. Default true. */
  readonly dirty?: boolean
  /** The save is in flight: a spinner on Save, no Discard. */
  readonly saving?: boolean
  /** Save refused for a reason the form already says (an invalid field). */
  readonly saveDisabled?: boolean
  readonly testID?: string
}

/**
 * SaveDiscardBar — THE Save / Discard pair of an edit form: edits stay in a local draft, Save writes it once, Discard
 * returns to what is stored. Rendered inside the form, below its fields: one row on the elevated
 * layer with a full 1px border and `RADIUS.lg` corners. The plugin settings form and the widget designer use it.
 * Inside a screen scroller (`KitScreenScroll`) it is drawn in the scroller's fixed place at the bottom instead.
 */
export function SaveDiscardBar(props: SaveDiscardBarProps): React.JSX.Element {
  // The entry under it asks at each render whether this place is still shown.
  'use no memo'
  const slot = useSaveSlot()
  if (slot === null) return <SaveDiscardBarView {...props} />
  const { onSave, onDiscard, message, dirty = true, saving = false, saveDisabled = false, testID } = props
  return (
    <SaveBarEntry
      store={slot}
      pending={null}
      {...(message === undefined ? {} : { message })}
      {...(testID === undefined ? {} : { testID })}
      dirty={dirty}
      saving={saving}
      invalid={saveDisabled}
      onSave={onSave}
      onDiscard={onDiscard}
    />
  )
}

/** The drawing alone, for the slot that shows it. */
export function SaveDiscardBarView({
  onSave,
  onDiscard,
  message,
  dirty = true,
  saving = false,
  saveDisabled = false,
  testID,
}: SaveDiscardBarProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <View
      testID={testID}
      style={[styles.bar, { backgroundColor: colors.backgroundElevated, borderColor: colors.border }]}
    >
      {message !== undefined ? (
        <Text numberOfLines={2} style={[styles.message, { color: colors.foregroundMuted }]}>
          {message}
        </Text>
      ) : null}
      <Button
        label={t('v2.saveBar.discard')}
        kind="secondary"
        grow={message === undefined}
        onPress={onDiscard}
        disabled={!dirty || saving}
        testID={testID === undefined ? undefined : `${testID}-discard`}
      />
      <Button
        label={t('v2.saveBar.save')}
        grow={message === undefined}
        onPress={onSave}
        busy={saving}
        disabled={!dirty || saveDisabled}
        testID={testID === undefined ? undefined : `${testID}-save`}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    padding: SPACING.lg,
    borderWidth: 1,
    borderRadius: RADIUS.lg,
  },
  message: { flex: 1, fontSize: TYPOGRAPHY.size.md },
})
