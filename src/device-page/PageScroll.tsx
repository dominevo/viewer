/** The scroll of a device page and of the pages it opens; it stands still while a slider is being dragged. */
import React from 'react'
import { StyleSheet } from 'react-native'

import { useControlDragActive } from '../components/ui/control-drag-lock.js'
import { KeyboardAwareScrollView } from '../components/ui/KeyboardInset.js'
import { SPACING } from '../theme/tokens.js'

export function PageScroll({ children, testID }: { readonly children: React.ReactNode; readonly testID?: string }): React.JSX.Element {
  const dragging = useControlDragActive()
  return (
    <KeyboardAwareScrollView testID={testID} style={styles.fill} contentContainerStyle={styles.content} scrollEnabled={!dragging} showsVerticalScrollIndicator={false}>
      {children}
    </KeyboardAwareScrollView>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { gap: SPACING.xl, paddingTop: SPACING.md, paddingBottom: SPACING['2xl'] },
})
