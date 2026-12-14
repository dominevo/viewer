/**
 * ActivityButton — the Activity centre's button: on the shell rail above the avatar (every
 * app), and in the phone capsule where no top bar carries the avatar.
 *
 * A circle with the Activity glyph. Idle it is quiet (a hairline ring: still
 * tappable, because the history is behind it). While work runs the ring
 * fills / turns and a count badge says how many; when something finished and
 * was not opened yet, a "ready" dot sits on the corner. The signals are drawn
 * by `ActivityHalo`, the same piece the avatar wears on a phone. Absent while
 * the centre has nothing to show. Tapping opens `ActivityPopover` beside it.
 */
import type { ViewInstance } from 'react-native'
import React, { memo, useRef, useState, type RefObject } from 'react'
import { Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'

import { hapticTap } from '../lib/haptics.js'
import { Activity } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { ActivityHalo } from './ActivityHalo.js'
import { ActivityPopover } from './ActivityPopover.js'
import { useActivitySignals } from './use-activity-signals.js'
import type { AnchorRect } from '../components/ui/dropdown-placement.js'

export const ACTIVITY_BUTTON_TEST_ID = 'activity-button'

const SIZE = 38
const RING_WIDTH = 3

export interface ActivityButtonProps {
  readonly menuAlign?: 'start' | 'end'
  /** The block the popover hangs from; the button itself when absent. */
  readonly anchorRef?: RefObject<ViewInstance | null>
  /** A caption drawn with the button (the shell rail); it exists only while the button does. */
  readonly caption?: { readonly text: string; readonly rowStyle: StyleProp<ViewStyle>; readonly textStyle: StyleProp<TextStyle> }
}

export const ActivityButton = memo(function ActivityButton({ menuAlign = 'end', anchorRef: blockRef, caption }: ActivityButtonProps): React.JSX.Element {
  const { colors } = useTheme()
  const [open, setOpen] = useState(false)
  const anchorRef = useRef<ViewInstance>(null)
  const [anchor, setAnchor] = useState<AnchorRect | null>(null)
  const signals = useActivitySignals(open)
  // In the rail only while there is something to look at; kept while its own
  // popover is open so clearing the last row does not pull the anchor away.
  if (!signals.present && !open) return <></>

  return (
    <>
      <View ref={anchorRef} collapsable={false} style={caption?.rowStyle}>
        <Pressable
          testID={ACTIVITY_BUTTON_TEST_ID}
          onPress={() => {
            hapticTap()
            const target = blockRef ?? anchorRef
            target.current?.measureInWindow((x, y, width, height) => {
              setAnchor({ x, y, width, height })
              setOpen(true)
            })
          }}
          accessibilityRole="button"
          accessibilityLabel={signals.label}
          hitSlop={6}
          style={styles.hit}
        >
          <ActivityHalo size={SIZE} ringWidth={RING_WIDTH} signals={signals} idleRing>
            <Activity size={18} color={signals.running > 0 ? colors.foreground : colors.foregroundMuted} />
          </ActivityHalo>
        </Pressable>
        {caption === undefined ? null : (
          <Text numberOfLines={1} style={caption.textStyle}>
            {caption.text}
          </Text>
        )}
      </View>
      <ActivityPopover visible={open} onClose={() => setOpen(false)} anchor={anchor} menuAlign={menuAlign} />
    </>
  )
})

const styles = StyleSheet.create({
  hit: { alignItems: 'center', justifyContent: 'center', width: SIZE, height: SIZE },
})
