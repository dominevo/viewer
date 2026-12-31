/**
 * The remote of a media player (an infrared TV) in a sheet: the device's saved
 * remote layout, drawn by {@link RemotePad}, where a press sends that
 * button's command (`remote.sendCommand`). The header opens the same layout
 * full screen. The admin hero opens the same layout in a modal.
 */
import React from 'react'
import { ScrollView, StyleSheet, useWindowDimensions } from 'react-native'
import { useWindowInsets } from '../../navigation/shell-top-inset.js'
import { useTranslation } from 'react-i18next'
import { RemoteControl } from '../../lib/icons.js'
import { SheetHeader } from '../ui/SheetHeader.js'
import { SheetModal } from '../ui/SheetModal.js'
import { fullScreenBottomPad } from '../FullScreenFrame.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING } from '../../theme/tokens.js'
import { REMOTE_SHEET_MAX_WIDTH } from './RemoteKeyPad.js'
import { RemotePad, useRemoteReads } from './RemotePad.js'
import { RemoteNote } from './RemotePadView.js'

export interface RemoteSheetProps {
  readonly deviceId: number
  readonly deviceName: string
  readonly onClose: () => void
}

/** The tallest the sheet's card may be: the window below the status bar / Dynamic Island. */
export function remoteSheetMaxHeight(windowHeight: number, insetTop: number): number {
  return Math.max(0, windowHeight - insetTop)
}

export function RemoteSheet({ deviceId, deviceName, onClose }: RemoteSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useWindowInsets()
  const { height: windowHeight } = useWindowDimensions()
  const reads = useRemoteReads(deviceId)
  const answered = !reads.commands.isLoading && !reads.layout.isLoading
  return (
    <SheetModal
      visible
      onClose={onClose}
      backdropLabel={t('v2.common.close')}
      testID="remote-sheet"
      // A tall remote must stop below the status bar, never run under it.
      sheetStyle={[styles.sheet, { backgroundColor: colors.backgroundElevated, maxHeight: remoteSheetMaxHeight(windowHeight, insets.top) }]}
    >
      <SheetHeader
        title={t('v2.remote.title', { name: deviceName })}
        icon={RemoteControl}
        onClose={onClose}
      />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: fullScreenBottomPad(insets.bottom) - SPACING.xl }]}
        showsVerticalScrollIndicator={false}
      >
        <RemotePad
          deviceId={deviceId}
          reads={reads}
          maxWidth={REMOTE_SHEET_MAX_WIDTH}
          empty={answered ? <RemoteNote text={t('v2.remote.noLayout')} /> : null}
        />
      </ScrollView>
    </SheetModal>
  )
}

const styles = StyleSheet.create({
  sheet: {
    padding: SPACING.xl,
    gap: SPACING.md,
    borderTopLeftRadius: RADIUS.xl,
    borderTopRightRadius: RADIUS.xl,
  },
  scroll: { flexShrink: 1 },
  scrollContent: { alignItems: 'center', gap: SPACING.md },
})
