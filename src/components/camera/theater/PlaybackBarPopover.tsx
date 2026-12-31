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
import { useOpenModalName } from '../../../lib/open-modals.js'
import type { ViewInstance } from 'react-native'
import React, { useCallback, useLayoutEffect, useState, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
// ui-check-ok: a popover portalled to the window on the web (RNW's Modal), not a sheet
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native'

import { MENU } from '../../../theme/tokens.js'
import { GlassPanel } from '../../ui/GlassPanel.js'
import { useClosedSignal, useHeldWhileOpen } from '../../ui/modal-close.js'
import {
  placePopover,
  type PopoverDirection,
  type PopoverSize,
  type WindowRect,
} from './popover-placement.js'
import { MODAL_ORIENTATIONS } from '../../ui/modal-orientations.js'
import { AppModal } from '../../ui/AppModal.js'

export interface PlaybackBarPopoverProps {
  readonly open: boolean
  readonly onClose: () => void
  /** The chip the menu hangs off — measured in window coordinates on web. */
  readonly anchorRef: RefObject<ViewInstance | null>
  /** The rows. Handed the direction the menu really opened in, because the
   *  rate list orders itself by it (`playbackRateMenuOrder`). */
  readonly children: (direction: PopoverDirection) => ReactNode
  /** The menu's window is gone, once per closing: from here on something else may be presented. */
  readonly onClosed?: () => void
}

export function PlaybackBarPopover(props: PlaybackBarPopoverProps): React.JSX.Element | null {
  // Nothing before the first opening; from then on the Modal stays mounted and only says whether it is visible.
  const opened = useHeldWhileOpen(true, props.open) === true
  if (!opened) return null
  return <PortalledMenu {...props} />
}

function PortalledMenu({ open, onClose, anchorRef, children, onClosed }: PlaybackBarPopoverProps): React.JSX.Element {
  const { t } = useTranslation()
  const viewport = useWindowDimensions()
  const [anchor, setAnchor] = useState<WindowRect | null>(null)
  const [size, setSize] = useState<PopoverSize | null>(null)
  useOpenModalName('bar-menu', open)
  const onDismissed = useClosedSignal(open, onClosed)

  // Measured at each opening and once the portal has mounted: the anchor does not move while the menu is open (the
  // backdrop takes every press). Forgotten at the close, or a rotated window would place the next one where the button
  // was.
  if (!open && anchor !== null) setAnchor(null)
  const measure = useCallback((): void => {
    anchorRef.current?.measureInWindow((x, y, width, height) => {
      setAnchor({ x, y, width, height })
    })
  }, [anchorRef])
  useLayoutEffect(() => {
    if (open) measure()
  }, [open, measure])

  const placement = anchor !== null && size !== null ? placePopover(anchor, size, viewport, 'up') : null
  const direction: PopoverDirection = placement?.direction ?? 'up'

  return (
    <AppModal
      name="bar-menu"
      transparent
      statusBarTranslucent
      visible={open}
      animationType="none"
      supportedOrientations={MODAL_ORIENTATIONS}
      onRequestClose={onClose}
      onDismiss={onDismissed}
    >
      <View style={StyleSheet.absoluteFill} onLayout={measure}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('v2.playback.closeMenu')}
        />
        <GlassPanel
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
    </AppModal>
  )
}

const styles = StyleSheet.create({
  menu: {
    minWidth: 84,
    padding: MENU.inset,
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
