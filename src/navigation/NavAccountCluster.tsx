/**
 * NavAccountCluster — the phone bottom capsule's last item: the Activity button
 * (only while the centre has something to show), drawn only where no top bar
 * carries the avatar — the camera detail and the inner screens. Where the home bar
 * is shown the avatar carries the Activity state instead (`ActivityHalo`), and on the
 * shell rail the Activity button sits above the avatar. The account is not here.
 */
import type { ViewInstance } from 'react-native'
import React, { memo, useRef } from 'react'
import { StyleSheet, View } from 'react-native'

import { ActivityButton } from '../activity/ActivityButton.js'
import { SPACING } from '../theme/tokens.js'

export const NavAccountCluster = memo(function NavAccountCluster(): React.JSX.Element {
  // The Activity popover opens against this block.
  const blockRef = useRef<ViewInstance>(null)
  return (
    <View ref={blockRef} collapsable={false} style={styles.row}>
      {/* Absent while the Activity centre has nothing undismissed. */}
      <ActivityButton menuAlign="end" anchorRef={blockRef} />
    </View>
  )
})

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: SPACING.md,
    paddingRight: SPACING.xl,
  },
})
