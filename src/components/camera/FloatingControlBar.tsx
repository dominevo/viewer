/**
 * FloatingControlBar — the control surface of the grid wall (`GridControlBar`),
 * and its ONE consumer today.
 *
 * `GridControlBar` has two hosts: the grid page, where the bar FLOATS over a
 * full-bleed wall and auto-hides, and camera-detail's wall, where it is DOCKED
 * (`docked`) in a strip of its own under the cells. There the wall shares the
 * screen with the timeline and the reel, and a bar floating over the bottom row
 * would cover live picture, so it takes its own row, never hides (a collapsed
 * bar would leave an empty strip — or, sized to the handle, resize the wall on
 * every auto-hide), and opens its popovers upward over the cells as transient
 * sheets.
 *
 * ## Placement (the grid page)
 *
 * With a `placement` the floating bar is a RAIL down the left or right edge or
 * a BAR along the bottom (`grid/grid-toolbar-placement`), standing off the
 * window by the safe-area `insets` of the edge it hugs, so the notch and the
 * home indicator never sit on a button. Its popover opens on the side facing
 * the wall (beside a rail, above a bar). Without `placement` it is the bottom
 * pill it has always been, so the docked host is untouched.
 *
 * Compaction is stepped and has NO overflow menu (`control-toolbar-fit`):
 * the gap closes, then the controls shrink, then the bar scrolls along its
 * axis. Collapsed, a placed bar leaves a stub — back (when the page has one)
 * and a button to bring the bar back — so the page needs no second back button.
 *
 * Every button carries a localized `tip`: a hover tooltip on web (`Tooltip`)
 * and the `accessibilityLabel` on every platform. Purely presentational —
 * state lives in the owning surface.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { View, Text, Pressable, ScrollView, StyleSheet } from 'react-native'
import { useViewportSize } from '../../hooks/use-viewport-size.js'
import {
  ArrowLeft, Check, type LucideIcon,
  PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, PanelBottomClose, PanelBottomOpen,
} from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { Tooltip } from '../ui/Tooltip.js'
import { SPACING, RADIUS } from '../../theme/tokens.js'
import {
  toolbarOffsets,
  type ToolbarEdge,
  type ToolbarInsets,
  type ToolbarPlacement,
} from '../../grid/grid-toolbar-placement.js'
import { fitControlToolbar, CONTROL_SIZE } from './control-toolbar-fit.js'

/** Ms of inactivity before the bar auto-collapses to its edge handle. */
const AUTO_HIDE_MS = 4500
/** The bar's own padding + border across its thickness. */
const BAR_CHROME = SPACING.sm * 2 + 2
const NO_INSETS: ToolbarInsets = { top: 0, bottom: 0, left: 0, right: 0 }

/** Which divider-separated run an action belongs to. */
export type ControlBarGroup = 'transport' | 'view' | 'manage'

/** The bar's three arrows: GO BACK, HIDE the bar, SHOW it again. Back is an
 *  arrow; hide and show are the panel glyphs of the bar's own edge, so the two
 *  can never look alike on any edge. */
export function controlBarIcons(edge: ToolbarEdge | null): {
  readonly back: LucideIcon
  readonly hide: LucideIcon
  readonly show: LucideIcon
} {
  if (edge === 'left') return { back: ArrowLeft, hide: PanelLeftClose, show: PanelLeftOpen }
  if (edge === 'right') return { back: ArrowLeft, hide: PanelRightClose, show: PanelRightOpen }
  return { back: ArrowLeft, hide: PanelBottomClose, show: PanelBottomOpen }
}

/** One bar button: a direct action (`onPress`) or a popover (`panel`). */
export interface ControlBarAction {
  /** Stable key — also identifies the open popover. */
  readonly key: string
  readonly icon: LucideIcon
  /** Localized tooltip / accessibility label. */
  readonly tip: string
  readonly active?: boolean
  /** Small text badge beside the icon (e.g. quality tier letter). */
  readonly badge?: string
  /** Disable the button (e.g. while a snapshot is in flight). */
  readonly disabled?: boolean
  /** Actions of different groups are told apart by a divider. */
  readonly group?: ControlBarGroup
  /** Direct action — closes any open popover and re-arms auto-hide. */
  readonly onPress?: () => void
  /** Popover content beside/above the bar; pressing the button toggles it. The
   *  render prop receives `close` so option rows can dismiss on select. */
  readonly panel?: (close: () => void) => React.ReactNode
  /** Wrap the popover content in a capped ScrollView (long lists). */
  readonly panelScroll?: boolean
}

export interface FloatingControlBarProps {
  /** Optional leading back button. */
  readonly onBack?: () => void
  readonly backTip?: string
  readonly actions: readonly ControlBarAction[]
  /** Localized tips for the collapse/expand affordances. */
  readonly hideTip: string
  readonly showTip: string
  /**
   * The open popover's action key — CONTROLLED by the host.
   *
   * It used to be this component's own `useState`, which meant the page hosting
   * the bar could not tell whether a menu was up, let alone close it: a tap on
   * the grid left the popover standing and went through to a tile. "What is
   * open" is a fact about the PAGE (`grid/panel-dismiss`), not about the bar,
   * and only one surface can own it.
   */
  readonly panelKey: string | null
  readonly onPanelKey: (key: string | null) => void
  /**
   * In the flow instead of floating: the bar sits in the row its host gives it,
   * never auto-hides and draws no collapse button. Absent ⇒ the floating bar
   * the grid page has always had.
   */
  readonly docked?: boolean
  /** Edge and axis of a floating bar. Absent ⇒ the legacy bottom pill. */
  readonly placement?: ToolbarPlacement
  /** The window's safe-area insets; read only with a `placement`. */
  readonly insets?: ToolbarInsets
}

export function FloatingControlBar({
  onBack,
  backTip,
  actions,
  hideTip,
  showTip,
  panelKey,
  onPanelKey,
  docked = false,
  placement,
  insets = NO_INSETS,
}: FloatingControlBarProps) {
  const { colors } = useTheme()
  const { width: winW, height: winH } = useViewportSize()
  const [expanded, setExpanded] = useState(true)
  // Every interaction bumps the epoch; the effect below (re)arms the auto-hide
  // timeout keyed on it. Pure state (no timer refs) so render-prop panels can
  // safely call `close` — and the countdown SUSPENDS while a popover is open.
  const [interactionEpoch, setInteractionEpoch] = useState(0)
  const bump = useCallback(() => setInteractionEpoch((v) => v + 1), [])

  useEffect(() => {
    if (docked || !expanded || panelKey !== null) return
    const t = setTimeout(() => setExpanded(false), AUTO_HIDE_MS)
    return () => clearTimeout(t)
  }, [docked, expanded, panelKey, interactionEpoch])

  // A popover opened on one edge must not follow the bar to another one.
  const edge = placement?.edge ?? null
  useEffect(() => {
    onPanelKey(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the edge IS the trigger
  }, [edge])

  const closePanel = useCallback(() => { onPanelKey(null); setInteractionEpoch((v) => v + 1) }, [onPanelKey])

  const vertical = placement?.orientation === 'vertical'
  const offsets = useMemo(() => (edge === null ? null : toolbarOffsets(edge, insets)), [edge, insets])

  const separators = useMemo(() => {
    let n = onBack !== undefined ? 1 : 0
    for (let i = 1; i < actions.length; i += 1) if (actions[i]?.group !== actions[i - 1]?.group) n += 1
    return docked ? n : n + 1
  }, [actions, onBack, docked])
  const fit = useMemo(() => {
    if (placement === undefined || offsets === null) return null
    const available = vertical
      ? winH - offsets.top - offsets.bottom
      : winW - offsets.left - offsets.right - SPACING.lg * 2
    return fitControlToolbar({
      available: available > 0 ? available : null,
      buttons: actions.length + (onBack ? 1 : 0) + (docked ? 0 : 1),
      badges: actions.filter((a) => a.badge !== undefined).length,
      separators,
    })
  }, [placement, offsets, vertical, winH, winW, actions, onBack, docked, separators])
  const size = fit?.size ?? null

  if (!expanded && !docked) {
    if (placement === undefined || offsets === null || edge === null) {
      return (
        <Pressable
          onPress={() => setExpanded(true)}
          accessibilityRole="button"
          accessibilityLabel={showTip}
          style={[styles.handle, { backgroundColor: colors.surface, borderColor: colors.border }]}
          hitSlop={10}
        >
          <PanelBottomOpen size={18} color={colors.foreground} />
        </Pressable>
      )
    }
    // The stub: back (when the page has one) and the way to bring the bar back.
    const { show: ExpandIcon } = controlBarIcons(edge)
    return (
      <View style={[styles.wrap, wrapBox(edge, offsets)]} pointerEvents="box-none">
        <View
          style={[
            styles.bar,
            styles.barPlaced,
            vertical ? styles.barColumn : styles.barRow,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          {onBack ? <BarButton icon={controlBarIcons(edge).back} tip={backTip ?? ''} onPress={onBack} size={CONTROL_SIZE} testID="grid-toolbar-stub-back" /> : null}
          <BarButton icon={ExpandIcon} tip={showTip} onPress={() => setExpanded(true)} size={CONTROL_SIZE} testID="grid-toolbar-stub-show" />
        </View>
      </View>
    )
  }

  const openAction = actions.find((a) => a.key === panelKey && a.panel !== undefined)
  const thickness = (size ?? CONTROL_SIZE) + BAR_CHROME

  const buttons: React.ReactNode[] = []
  if (onBack) {
    buttons.push(<BarButton key="__back" icon={controlBarIcons(edge).back} tip={backTip ?? ''} onPress={onBack} size={size} testID="grid-toolbar-back" />)
    buttons.push(<Sep key="__sep-back" vertical={vertical === true} />)
  }
  actions.forEach((action, i) => {
    const prev = actions[i - 1]
    if (prev !== undefined && prev.group !== action.group) buttons.push(<Sep key={`__sep-${action.key}`} vertical={vertical === true} />)
    buttons.push(
      <BarButton
        key={action.key}
        icon={action.icon}
        tip={action.tip}
        active={(action.active ?? false) || (action.panel !== undefined && panelKey === action.key)}
        badge={action.badge}
        disabled={action.disabled}
        size={size}
        testID={`grid-toolbar-${action.key}`}
        onPress={() => {
          if (action.panel !== undefined) {
            onPanelKey(panelKey === action.key ? null : action.key)
          } else {
            action.onPress?.()
            onPanelKey(null)
          }
          bump()
        }}
      />,
    )
  })
  if (!docked) {
    const { hide: HideIcon } = controlBarIcons(edge)
    buttons.push(<Sep key="__sep-hide" vertical={vertical === true} />)
    buttons.push(
      <BarButton
        key="__hide"
        icon={HideIcon}
        tip={hideTip}
        size={size}
        testID="grid-toolbar-hide"
        onPress={() => { onPanelKey(null); setExpanded(false) }}
      />,
    )
  }

  const barStyle = [
    styles.bar,
    docked && styles.barDocked,
    placement !== undefined && styles.barPlaced,
    placement !== undefined && (vertical ? styles.barColumn : styles.barRow),
    { backgroundColor: colors.surface, borderColor: colors.border },
  ]
  const gapStyle = fit ? { gap: fit.gap } : null

  const popover = openAction?.panel ? (
    <View
      style={[
        styles.popover,
        docked && styles.popoverDocked,
        placement !== undefined && styles.popoverPlaced,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      {openAction.panelScroll ? (
        <ScrollView style={styles.popoverScroll}>{openAction.panel(closePanel)}</ScrollView>
      ) : (
        <View>{openAction.panel(closePanel)}</View>
      )}
    </View>
  ) : null

  if (placement === undefined || offsets === null || edge === null) {
    return (
      <>
        {popover}
        <View style={barStyle} pointerEvents="box-none">{buttons}</View>
      </>
    )
  }

  const bar = (
    <View style={barStyle} pointerEvents="box-none">
      {fit?.scroll ? (
        <ScrollView
          horizontal={!vertical}
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[vertical ? styles.barColumn : styles.barRow, gapStyle]}
        >
          {buttons}
        </ScrollView>
      ) : (
        <View style={[vertical ? styles.barColumn : styles.barRow, gapStyle]}>{buttons}</View>
      )}
    </View>
  )
  const popoverBox = popoverWrapBox(edge, offsets, thickness)
  return (
    <>
      {popover ? (
        <View style={[styles.wrap, popoverBox]} pointerEvents="box-none">{popover}</View>
      ) : null}
      <View style={[styles.wrap, wrapBox(edge, offsets)]} pointerEvents="box-none">{bar}</View>
    </>
  )
}

/** The box the bar is centred in: the rail's whole side, or the bottom strip. */
function wrapBox(edge: ToolbarEdge, o: { top: number; bottom: number; left: number; right: number }) {
  if (edge === 'bottom') return { left: o.left, right: o.right, bottom: o.bottom, alignItems: 'center' as const }
  return edge === 'left'
    ? { left: o.left, top: o.top, bottom: o.bottom, justifyContent: 'center' as const }
    : { right: o.right, top: o.top, bottom: o.bottom, justifyContent: 'center' as const }
}

/** The same box, pushed off the bar by its thickness, so the popover opens on
 *  the wall's side of it. */
function popoverWrapBox(
  edge: ToolbarEdge,
  o: { top: number; bottom: number; left: number; right: number },
  thickness: number,
) {
  const push = thickness + SPACING.sm
  if (edge === 'bottom') {
    return { left: o.left, right: o.right, bottom: o.bottom + push, alignItems: 'center' as const }
  }
  return edge === 'left'
    ? { left: o.left + push, top: o.top, bottom: o.bottom, justifyContent: 'center' as const, alignItems: 'flex-start' as const }
    : { right: o.right + push, top: o.top, bottom: o.bottom, justifyContent: 'center' as const, alignItems: 'flex-end' as const }
}

function Sep({ vertical }: { readonly vertical: boolean }) {
  const { colors } = useTheme()
  return <View style={[vertical ? styles.sepH : styles.sep, { backgroundColor: colors.border }]} />
}

/** One selectable row inside a bar popover (label + check). */
export function ControlBarOption({
  label,
  selected,
  onPress,
}: {
  readonly label: string
  readonly selected: boolean
  readonly onPress: () => void
}) {
  const { colors } = useTheme()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={({ pressed }) => [styles.optionRow, { backgroundColor: pressed ? colors.surfaceHover : 'transparent' }]}
    >
      <Text style={{ flex: 1, color: colors.foreground, fontSize: 14 }}>{label}</Text>
      {selected ? <Check size={16} color={colors.primary} /> : null}
    </Pressable>
  )
}

/** A leading icon+label row for popovers (master rows like mute-all). */
export function ControlBarLeadRow({
  icon: Icon,
  label,
  onPress,
}: {
  readonly icon: LucideIcon
  readonly label: string
  readonly onPress: () => void
}) {
  const { colors } = useTheme()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.optionRow, { backgroundColor: pressed ? colors.surfaceHover : 'transparent' }]}
    >
      <Icon size={16} color={colors.primary} />
      <Text style={{ flex: 1, color: colors.foreground, fontSize: 14, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  )
}

/** Thin divider between popover sections. */
export function ControlBarDivider() {
  const { colors } = useTheme()
  return <View style={[styles.popoverDivider, { backgroundColor: colors.border }]} />
}

/** One icon-only bar button. `tip` is both the web hover tooltip and the
 *  accessibility label on every platform. A `size` makes it a fixed square
 *  (the placed bar's compaction step); without one it is the legacy padded pill. */
function BarButton({
  icon: Icon,
  tip,
  onPress,
  active = false,
  badge,
  disabled = false,
  size = null,
  testID,
}: {
  readonly icon: LucideIcon
  readonly tip: string
  readonly onPress: () => void
  readonly active?: boolean
  readonly badge?: string
  readonly disabled?: boolean
  readonly size?: number | null
  readonly testID?: string
}) {
  const { colors } = useTheme()
  return (
    <Tooltip label={tip}>
      <Pressable
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={tip}
        accessibilityState={{ selected: active, disabled }}
        testID={testID}
        hitSlop={6}
        style={({ pressed }) => [
          styles.btn,
          size !== null && { minWidth: size, height: size, justifyContent: 'center' as const },
          {
            backgroundColor: active ? colors.primary : pressed ? colors.surfaceHover : 'transparent',
            opacity: disabled ? 0.4 : 1,
          },
        ]}
      >
        <Icon size={18} color={active ? colors.primaryForeground : colors.foreground} />
        {badge ? (
          <Text style={[styles.badge, { color: active ? colors.primaryForeground : colors.foreground }]}>{badge}</Text>
        ) : null}
      </Pressable>
    </Tooltip>
  )
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    bottom: SPACING.lg,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs / 2,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    maxWidth: '96%',
    shadowColor: '#000', // ui-check-ok: elevation shadow, black in both themes, pre-existing
    shadowOpacity: 0.4,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 6,
  },
  /** Placed: the wrapper positions it, so it is in the flow of its box. */
  barPlaced: {
    position: 'relative',
    bottom: undefined,
    alignSelf: 'auto',
    maxWidth: '100%',
    maxHeight: '100%',
    padding: SPACING.sm,
  },
  barRow: { flexDirection: 'row', alignItems: 'center' },
  barColumn: { flexDirection: 'column', alignItems: 'center' },
  /** The full-edge box a placed bar or popover is centred in. */
  wrap: { position: 'absolute' },
  /** Docked: in the host's row, centred, no lift off the edge. */
  barDocked: {
    position: 'relative',
    bottom: 0,
    shadowOpacity: 0,
    elevation: 0,
  },
  popover: {
    position: 'absolute',
    bottom: 64,
    alignSelf: 'center',
    minWidth: 220,
    maxWidth: '92%',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    paddingVertical: SPACING.xs,
    paddingHorizontal: SPACING.xs,
    shadowColor: '#000', // ui-check-ok: elevation shadow, black in both themes, pre-existing
    shadowOpacity: 0.4,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 8,
  },
  /** Placed: the wrapper opens it on the wall's side of the bar. */
  popoverPlaced: {
    position: 'relative',
    bottom: undefined,
    alignSelf: 'auto',
    maxHeight: '100%',
  },
  popoverScroll: { maxHeight: 220 },
  /** Docked: opens upward from the top of the host's row, over the cells. */
  popoverDocked: {
    bottom: '100%',
    marginBottom: SPACING.xs,
    zIndex: 10,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.md,
  },
  popoverDivider: {
    height: 1,
    marginVertical: SPACING.xs / 2,
    marginHorizontal: SPACING.sm,
  },
  handle: {
    position: 'absolute',
    bottom: SPACING.lg,
    alignSelf: 'center',
    width: 56,
    height: 28,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000', // ui-check-ok: elevation shadow, black in both themes, pre-existing
    shadowOpacity: 0.4,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 6,
  },
  sep: {
    width: 1,
    height: 20,
    marginHorizontal: 2,
  },
  /** A divider across a vertical rail. */
  sepH: {
    height: 1,
    width: 20,
    marginVertical: 2,
  },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.lg,
  },
  badge: {
    fontSize: 11,
    fontWeight: '700',
  },
})
