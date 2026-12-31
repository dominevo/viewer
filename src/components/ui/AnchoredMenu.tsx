/**
 * AnchoredMenu — a card on the control that opened it, with arbitrary
 * children. A menu of ROWS never uses it directly: that is `RowsMenu`, which
 * is a sheet on a compact window. Used directly by what must stay a card at
 * every width: a popover of content, a menu over a live picture or a timeline.
 *
 * Transparent scrim: a dimmed overlay reads as a page-level modal, which
 * is the thing this exists to replace.
 *
 * The card is DENSE GLASS (operator, 2026-12-25; it was opaque from 2026-11-27,
 * and thin glass before that): the colour behind passes softly, shapes and text
 * do not. Every menu in the app (the `⋯` menus, the Library filter / sort menus,
 * the select lists, the activity popover) is this one material,
 * `GLASS.menu`, and this one geometry, `MENU`: detached from its button, soft
 * corners, rows inset so their highlight is concentric with the card.
 *
 * The card does not clip: its shadow is drawn outside its box. The body inside
 * it is what clips, at the card's own radius, so a scrolled list is cut by the
 * corner and never by a straight edge above it.
 */
import { useOpenModalName } from '../../lib/open-modals.js'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
// ui-check-ok: the kit anchored menu owns its Modal, like SheetModal (pre-existing)
import {
  Modal,
  Pressable,
  StyleSheet,
  View,
  ViewStyle,
  type LayoutChangeEvent,
} from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import { MOTION, menuOrigin, springTo, useReducedMotion } from '../../theme/motion.js'
import { useViewportSize } from '../../hooks/use-viewport-size.js'
import { useTheme } from '../../theme/theme-provider.js'
import { MENU } from '../../theme/tokens.js'
import { useDialogBlocker } from './DialogHost.js'
import { useClosedSignal, useHeldWhileOpen } from './modal-close.js'
import { MenuGlassFill } from './GlassPanel.js'
import {
  DROPDOWN_GUTTER,
  placeAnchoredDropdown,
  type AnchorRect,
  type DropdownAlign,
  type DropdownPlacement,
  type Size,
} from './dropdown-placement.js'
import { KeyboardAwareScrollView } from './KeyboardInset.js'
import { MODAL_ORIENTATIONS } from './modal-orientations.js'

export interface AnchoredMenuProps {
  readonly visible: boolean
  readonly onRequestClose: () => void
  readonly anchor: AnchorRect | null
  readonly children: React.ReactNode
  readonly align?: DropdownAlign
  /** The least width of the BODY; the card adds its inset (`MENU.inset`) at each side. */
  readonly minWidth?: number
  /**
   * As wide as its entries, between `minWidth` (default `MENU.minWidth`, here
   * the card's) and `MENU.maxWidth`, inside the gutters. For a menu of rows; a
   * body that stretches (a filter list) has no width of its own to be sized to.
   */
  readonly fit?: boolean
  /**
   * The exact width of the body. Absent ⟺ at least `minWidth`, and a card at
   * least as wide as the anchor; present, that wide whatever the anchor is.
   */
  readonly width?: number
  readonly estimatedHeight?: number
  /** Force above/below when the caller already knows (footer chip → above). */
  readonly preferredPlacement?: DropdownPlacement
  /**
   * Dim everything behind the menu (the default stays transparent). Used by a
   * menu that belongs to ONE thing on the page, which `highlight` then draws
   * again above the dim, at the anchor's place.
   */
  readonly scrim?: boolean
  /** Drawn above the scrim exactly over the anchor; never takes a touch. */
  readonly highlight?: React.ReactNode
  /** The menu's window is gone, once per closing: from here on something else may be presented. */
  readonly onClosed?: () => void
}

/** Tallest a menu is assumed to be (px) when placing it; also the cap of a sheet-height body. */
export const MENU_MAX_ESTIMATE = 480

/** The body's width when a caller states none. */
const DEFAULT_BODY_WIDTH = 240

export function AnchoredMenu({
  visible,
  onRequestClose,
  anchor,
  children,
  align = 'start',
  minWidth,
  fit = false,
  width,
  estimatedHeight = MENU_MAX_ESTIMATE,
  preferredPlacement,
  scrim = false,
  highlight,
  onClosed,
}: AnchoredMenuProps): React.JSX.Element | null {
  const window = useViewportSize()
  const { colors } = useTheme()

  // Never wider than the viewport inside its gutters: a card wider than that
  // is clamped to the left gutter and cut at the right one.
  const available = window.width - 2 * DROPDOWN_GUTTER
  const chrome = 2 * MENU.inset
  const leastWidth = Math.min(
    fit
      ? (minWidth ?? MENU.minWidth)
      : width !== undefined
        ? width + chrome
        : Math.max((minWidth ?? DEFAULT_BODY_WIDTH) + chrome, anchor?.width ?? 0),
    available,
  )
  // Placed from the estimate on the first frame (still transparent), from the card's own box after it.
  const [measured, setMeasured] = useState<Size | null>(null)
  const onCardLayout = useCallback((event: LayoutChangeEvent): void => {
    const { width: w, height: h } = event.nativeEvent.layout
    setMeasured((prev) => (prev?.width === w && prev.height === h ? prev : { width: w, height: h }))
  }, [])
  const menuWidth = fit ? Math.min(Math.max(leastWidth, measured?.width ?? 0), available) : leastWidth
  const height = measured?.height ?? Math.min(MENU_MAX_ESTIMATE, estimatedHeight)

  const placed = useMemo(() => {
    if (anchor === null) return null
    return placeAnchoredDropdown({
      trigger: anchor,
      menuSize: { width: menuWidth, height },
      windowSize: { width: window.width, height: window.height },
      align,
      ...(preferredPlacement !== undefined ? { preferredPlacement } : {}),
    })
  }, [anchor, align, height, menuWidth, preferredPlacement, window.height, window.width])

  // A dialog raised while this menu is up may have been refused: ask again
  // the moment it closes.
  useDialogBlocker(visible)

  // Opens FROM the anchor: the scale grows out of the point of the menu nearest
  // the trigger, with a fade. The Modal itself does not animate.
  const reduced = useReducedMotion()
  const open = useSharedValue<number>(reduced ? 1 : 0)
  useEffect(() => {
    if (visible) open.set(springTo(1, reduced, MOTION.menu.spring))
    else open.set(0)
  }, [visible, open, reduced])
  const scrimStyle = useAnimatedStyle(() => ({ opacity: open.get() }))
  const openStyle = useAnimatedStyle(() => ({
    opacity: open.get(),
    transform: [{ scale: MOTION.menu.fromScale + (1 - MOTION.menu.fromScale) * open.get() }],
  }))

  // The Modal stays mounted and says `visible={false}`: a closing menu goes on showing what it showed until it is gone.
  const showing = visible && placed !== null
  useOpenModalName('menu', showing)
  const onDismissed = useClosedSignal(showing, onClosed)
  const shown = useHeldWhileOpen(
    placed === null ? null : { placed, anchor, menuWidth, leastWidth, children, scrim, highlight },
    showing,
  )

  if (shown === null) return null

  const origin = menuOrigin(
    shown.anchor ?? { x: 0, width: 0 },
    { left: shown.placed.left, width: shown.menuWidth },
    shown.placed.placement,
  )

  const menuStyle: ViewStyle = {
    left: shown.placed.left - DROPDOWN_GUTTER,
    maxHeight: shown.placed.maxHeight,
    ...(fit
      ? { minWidth: shown.leastWidth, maxWidth: Math.max(shown.leastWidth, Math.min(MENU.maxWidth, available)) }
      : { width: shown.menuWidth }),
  }

  return (
    <Modal
      visible={showing}
      onDismiss={onDismissed}
      transparent
      animationType="none"
      // Without this iOS forces the app to portrait while the menu is open.
      supportedOrientations={MODAL_ORIENTATIONS}
      onRequestClose={onRequestClose}
    >
      <Pressable style={styles.scrim} onPress={onRequestClose}>
        {shown.scrim ? (
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { backgroundColor: colors.background + 'CC' }, scrimStyle]}
          />
        ) : null}
        {shown.scrim && shown.highlight !== undefined && shown.anchor !== null ? (
          <View
            pointerEvents="none"
            style={[styles.highlight, { left: shown.anchor.x, top: shown.anchor.y, width: shown.anchor.width, height: shown.anchor.height }]}
          >
            {shown.highlight}
          </View>
        ) : null}
        {/* The lane spans the gutters whatever the card's place is, so a fitted card is offered the whole width. */}
        <View style={[styles.lane, { top: shown.placed.top }]} pointerEvents="box-none">
        <Animated.View
          testID="anchored-menu-card"
          onLayout={onCardLayout}
          style={[styles.menu, menuStyle, { transformOrigin: [origin.x, origin.y, 0] }, openStyle]}
        >
        <MenuGlassFill />
        <Pressable
          testID="anchored-menu-body"
          onPress={(e) => {
            e.stopPropagation()
          }}
          style={styles.menuBody}
        >
          <KeyboardAwareScrollView
            bounces={false}
            style={styles.scroll}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            nestedScrollEnabled
          >
            {shown.children}
          </KeyboardAwareScrollView>
        </Pressable>
        </Animated.View>
        </View>
      </Pressable>
    </Modal>
  )
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
  },
  menuBody: { flexShrink: 1, borderRadius: MENU.radius, overflow: 'hidden' },
  // A scroll view grows by default: under a card that only has a `maxHeight` the native layout then stretches it to that
  // height, and a menu of four rows reached the bottom of the screen. The browser does not, so only a phone showed it.
  scroll: { flexGrow: 0 },
  content: { padding: MENU.inset },
  lane: { position: 'absolute', left: DROPDOWN_GUTTER, right: DROPDOWN_GUTTER, zIndex: 40 },
  highlight: { position: 'absolute' },
  // Relative, not absolute: `left` then moves the card without narrowing the width it is offered.
  menu: { position: 'relative', alignSelf: 'flex-start' },
})
