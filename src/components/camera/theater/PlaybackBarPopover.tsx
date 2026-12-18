/**
 * The playback bar's dropdowns — the speed menu and the overflow menu — and
 * WHERE they open.
 *
 * Portalled to the window on every platform (a `Modal`), placed by
 * `placePopover` from the anchor's measured box, opening upward and flipping
 * down when there is no room above. Two reasons it is not drawn inside the bar:
 * no z-index inside the bar's box can lift it over the timeline toolbar above
 * (the empty sliver poking out from under the header, 2026-10-06), and an
 * in-bar child cannot take a press OUTSIDE its parent's bounds on native, so a
 * tap elsewhere never closed it (planning#1337). The full-window backdrop
 * takes that press. `MODAL_ORIENTATIONS` keeps the Modal from locking iOS to
 * portrait over a landscape player.
 */
import type { ViewInstance } from 'react-native'
import React, { useState, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
// ui-check-ok: a popover portalled to the window on the web (RNW's Modal), not a sheet
import { Modal, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native'

import { SPACING } from '../../../theme/tokens.js'
import { GlassPanel } from '../../ui/GlassPanel.js'
import { useTimelineScale } from './TimelineScaleProvider.js'
import {
  placePopover,
  type PopoverDirection,
  type PopoverSize,
  type WindowRect,
} from './popover-placement.js'
import { MODAL_ORIENTATIONS } from '../../ui/modal-orientations.js'

export interface PlaybackBarPopoverProps {
  readonly open: boolean
  readonly onClose: () => void
  /** The chip the menu hangs off — measured in window coordinates on web. */
  readonly anchorRef: RefObject<ViewInstance | null>
  /** The rows. Handed the direction the menu really opened in, because the
   *  rate list orders itself by it (`playbackRateMenuOrder`). */
  readonly children: (direction: PopoverDirection) => ReactNode
}

export function PlaybackBarPopover(props: PlaybackBarPopoverProps): React.JSX.Element | null {
  if (!props.open) return null
  return <PortalledMenu {...props} />
}

function PortalledMenu({ onClose, anchorRef, children }: PlaybackBarPopoverProps): React.JSX.Element {
  const { t } = useTranslation()
  const ui = useTimelineScale()
  const viewport = useWindowDimensions()
  const [anchor, setAnchor] = useState<WindowRect | null>(null)
  const [size, setSize] = useState<PopoverSize | null>(null)

  // Measured once the portal has mounted: the anchor does not move while the
  // menu is open (the backdrop takes every press), so one read is the truth.
  const onPortalLayout = (): void => {
    anchorRef.current?.measureInWindow((x, y, width, height) => {
      setAnchor({ x, y, width, height })
    })
  }

  const placement = anchor !== null && size !== null ? placePopover(anchor, size, viewport, 'up') : null
  const direction: PopoverDirection = placement?.direction ?? 'up'

  return (
    <Modal transparent statusBarTranslucent visible animationType="none" supportedOrientations={MODAL_ORIENTATIONS} onRequestClose={onClose}>
      <View style={StyleSheet.absoluteFill} onLayout={onPortalLayout}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('v2.playback.closeMenu')}
        />
        <GlassPanel
          radius={ui.radius.lg}
          onLayout={(e) => {
            const { width, height } = e.nativeEvent.layout
            setSize((prev) => (prev?.width === width && prev.height === height ? prev : { width, height }))
          }}
          style={[
            styles.menu,
            styles.portalMenu,
            // Drawn invisibly until both boxes are known, so the first frame
            // never shows the menu at the window's corner.
            placement === null ? styles.unplaced : { left: placement.left, top: placement.top },
          ]}
          accessibilityRole="menu"
        >
          {children(direction)}
        </GlassPanel>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  menu: {
    minWidth: 84,
    paddingVertical: SPACING.xs,
  },
  portalMenu: {
    position: 'absolute',
  },
  unplaced: {
    left: 0,
    top: 0,
    opacity: 0,
  },
})
