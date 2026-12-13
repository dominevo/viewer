/**
 * TimelineBodyHost — the box under the toolbar: the always-mounted timeline
 * with, when one is open, a panel laid over it.
 *
 * Owned by the timeline core. A panel COVERS the timeline, it never replaces
 * it, so the scroller's offset, the zoom, the measured viewport and every
 * decoded thumb survive opening and closing any panel. While covered the
 * timeline is frozen (no reconciliation for a surface nobody can see) and takes
 * no touches; the panel is an absolute overlay whose own host paints an opaque
 * background.
 */
import React from 'react'
import { StyleSheet, View } from 'react-native'

import { FreezeWhileCovered } from '../FreezeWhileCovered.js'

/**
 * The timeline's chrome, and whether it is drawn — one id per state.
 *
 * A marker rather than a style read: `react-native-web` compiles
 * `display: none` into a class name jsdom cannot interpret, and the chrome is
 * MOUNTED in both states, so counting nodes cannot tell them apart either.
 */
export const TIMELINE_CHROME_TEST_ID: Readonly<Record<'shown' | 'hidden', string>> = {
  shown: 'timeline-chrome',
  hidden: 'timeline-chrome-hidden',
}

export interface TimelineBodyHostProps {
  /** The chrome, OFF: the subtree keeps its instance but takes no space and no touches. */
  readonly chromeHidden: boolean
  readonly panelOpen: boolean
  /** The open panel, or null when the timeline owns the body. */
  readonly panel: React.ReactNode
  /** The timeline itself. */
  readonly children: React.ReactElement
}

export function TimelineBodyHost({
  chromeHidden,
  panelOpen,
  panel,
  children,
}: TimelineBodyHostProps): React.JSX.Element {
  return (
    <View
      // One marker per state: `react-native-web` compiles `display: none` into
      // an opaque class, so a mount test cannot read the chrome's visibility
      // off its style. See `mount-test-observability`.
      testID={TIMELINE_CHROME_TEST_ID[chromeHidden ? 'hidden' : 'shown']}
      style={[styles.bodyStack, chromeHidden ? styles.chromeHidden : null]}
    >
      <View style={styles.bodyLayer} pointerEvents={panelOpen ? 'none' : 'auto'}>
        <FreezeWhileCovered frozen={panelOpen || chromeHidden}>{children}</FreezeWhileCovered>
      </View>
      {panel === null ? null : <View style={styles.panelLayer}>{panel}</View>}
    </View>
  )
}

const styles = StyleSheet.create({
  /** The body is a STACK: the always-mounted timeline underneath, a panel
   *  overlay (opaque host) on top when one is open. */
  bodyStack: {
    flex: 1,
    minHeight: 0,
    position: 'relative',
  },
  bodyLayer: {
    flex: 1,
    minHeight: 0,
  },
  panelLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  /** The chrome, OFF. `display: 'none'` and not a zero height: the subtree must
   *  take no space AND no touches, while its instance — scroll offset, zoom,
   *  measured viewport — stays exactly where it was. */
  chromeHidden: {
    display: 'none',
  },
})

/** Style that switches a chrome subtree off while keeping its instance. */
export const chromeHiddenStyle = styles.chromeHidden
