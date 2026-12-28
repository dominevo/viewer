/**
 * BottomNavBar — the phone bottom navigation, wherever it is drawn.
 *
 * ## Why this is not inside `TabsNavigator` any more
 *
 * The bar used to be private to the tab navigator, so it existed only on the
 * tab screens; the camera detail is a STACK route pushed OVER the tabs and
 * paints opaque, so opening a camera hid the navigation entirely. It is the
 * Viewer's navigation at EVERY width (the shell rail is the app switcher).
 *
 * A detail route has no `<Tabs>` context, so it cannot drive `TabTrigger`. The
 * bar therefore takes its item wrapper from the caller: inside `<Tabs>` the navigator wraps each item in a `TabTrigger` (which
 * preserves per-tab state); outside it, the bar navigates with the router.
 * Same list, same highlight rule (`nav-items.ts`), so the two can never drift
 * into disagreeing about where you are.
 *
 * ## Its height is a declared number, not whatever the content comes to
 *
 * `bottom-nav-metrics.ts` owns it, and the camera detail SUBTRACTS it before
 * sizing the column under the picture. A bar that grew to its content would
 * make that subtraction a guess — see the metrics module for the rule this
 * repo already learned once with the rail width.
 */
import React, { useEffect } from 'react'
import { View, Text, StyleSheet } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'

import { hapticTap } from '../lib/haptics.js'
import { useTheme } from '../theme/theme-provider.js'
import { accentInk } from '../theme/tokens.js'
import { activeNavSegment, navItems, navPressAction, type NavItem } from './nav-items.js'
import { MOTION, timingTo, useReducedMotion } from '../theme/motion.js'
import { tabPillTarget } from './tab-pill.js'
import type { LucideIcon } from '../lib/icons.js'
import { CAMERAS_TAB_HREF } from './back-to-cameras.js'
import { resolveCamerasPress } from './cameras-press.js'
import { useAppStore } from '../apps/app-store.js'
import { useLastCameraStore } from '../store/last-camera-store.js'
import { BOTTOM_NAV_ICON_SIZE, BOTTOM_NAV_LABEL_SIZE } from './bottom-nav-metrics.js'
import { BottomNavCapsule } from './BottomNavCapsule.js'
import { NavAccountCluster } from './NavAccountCluster.js'
import { NavItemLink } from './NavItemLink.js'
import { BottomNavLabelProbe, fittedItemStyle, fittedPillTarget, useBottomNavFit } from './use-bottom-nav-fit.js'

/** Marker for the bar's root. `testID` reaches the web as `data-testid` and is
 *  inert on a device — the same idiom the shelf uses for its own guarantee. */
export const BOTTOM_NAV_TEST_ID = 'bottom-nav'

export interface NavItemWrapperProps {
  readonly item: NavItem
  readonly children: React.ReactElement
}

/** Wraps one bar entry. `TabsNavigator` supplies a `TabTrigger`; the default
 *  (used off the tab tree) adds nothing and lets the bar route itself. */
export type NavItemWrapper = (props: NavItemWrapperProps) => React.JSX.Element

function PlainWrapper({ children }: NavItemWrapperProps): React.JSX.Element {
  return children
}

export interface BottomNavBarProps {
  /** Current route path (`usePathname()`), for the active highlight. */
  readonly pathname: string
  /** `useSafeAreaInsets().bottom` — the home indicator the bar pads around. */
  readonly insetBottom: number
  /**
   * Wrap each entry — `TabTrigger asChild` inside `<Tabs>`. When omitted the
   * bar navigates itself, which is what a stacked detail route needs.
   */
  readonly wrapItem?: NavItemWrapper
  /**
   * True when the wrapper already performs the navigation (`TabTrigger` does),
   * so the bar must not also push. Defaults to false.
   */
  readonly wrapperNavigates?: boolean
  /**
   * Called on every entry press, before the bar's own routing. The shell frame (outside
   * `<Tabs>`) hands its tab-press executor here instead of a `TabTrigger` wrapper.
   */
  readonly onItemPress?: (item: NavItem) => void
  /**
   * `full` (default): the tabs and the Activity button at the right — the camera
   * detail has no top bar. `nav`: the home bar above carries the Activity state on
   * the avatar, so the capsule is the tabs alone.
   */
  readonly chrome?: 'full' | 'nav'
}

/**
 * Press feedback for a top-level destination — the SECOND documented exception
 * to the "navigation is silent" rule (see `lib/haptics-policy.ts`). Only when
 * the destination actually CHANGES: buzzing for a no-op promises something that
 * did not happen.
 */
function pressFeedback(isActive: boolean): void {
  if (isActive) return
  hapticTap()
}

export function BottomNavBar({
  pathname,
  insetBottom,
  wrapItem,
  wrapperNavigates = false,
  onItemPress,
  chrome = 'full',
}: BottomNavBarProps): React.JSX.Element {
  const { t } = useTranslation()
  const router = useRouter()
  const Wrapper = wrapItem ?? PlainWrapper
  const active = activeNavSegment(pathname)
  const rememberedCamera = useLastCameraStore((st) => st.current)
  const forgetLastCamera = useLastCameraStore((st) => st.forget)
  // Five labels do not fit equal slots on a narrow phone or at a larger text size: this bar is always the fitted one.
  const labels = navItems.map((item) => t(`nav.${item.key}`))
  const { fit, labelSize, onRowWidth, onLabelWidth } = useBottomNavFit(labels)

  return (
    <BottomNavCapsule
      testID={BOTTOM_NAV_TEST_ID}
      pillTestID="bottom-nav-pill"
      insetBottom={insetBottom}
      compact
      onRowWidth={onRowWidth}
      pillFor={(rowWidth) => fittedPillTarget(fit, navItems.findIndex((item) => item.segment === active), tabPillTarget(active, navItems, rowWidth))}
      // The Activity button at the right, where no top bar carries it. It is not a
      // destination — no highlight, no TabTrigger.
      trailing={chrome === 'full' ? <NavAccountCluster /> : null}
    >
      {navItems.map((item, index) => {
        const { key, segment, icon: Icon } = item
        const isActive = active === segment
        return (
          <Wrapper key={key} item={item}>
            <NavItemLink
              href={item.href}
              onPress={() => {
                // From a page an app opened, a tab is a choice of the Viewer: the app does not come back over it.
                useAppStore.getState().leaveVisitForViewer()
                onItemPress?.(item)
                // NOT `isActive`. A camera detail lights the Cameras entry,
                // so `isActive` was true there and the press was swallowed —
                // pressing Cameras while looking at a camera did nothing at
                // all. The question is whether we are ON the entry's route,
                // which is what `navPressAction` answers. The haptic follows
                // the same answer: leaving a camera for the list IS a change
                // of destination, and the rule is to buzz only for one.
                // Cameras is the one entry with somewhere ELSE to go: back to
                // the camera the operator never closed. See
                // `resolveCamerasPress` for the three cases.
                if (item.segment === CAMERAS_TAB_HREF) {
                  const press = resolveCamerasPress(pathname, rememberedCamera)
                  pressFeedback(press.kind === 'noop')
                  if (wrapperNavigates || press.kind === 'noop') return
                  if (press.kind === 'camera') {
                    router.push(press.href as typeof item.href)
                    return
                  }
                  if (press.forget) forgetLastCamera()
                  router.dismissTo(item.href)
                  return
                }
                const willNavigate = navPressAction(pathname, item.segment) === 'navigate'
                pressFeedback(!willNavigate)
                if (wrapperNavigates || !willNavigate) return
                // Off the tab tree this bar sits on a stacked
                // `containedTransparentModal`. `navigate` PUSHES a second tab
                // navigator on top of that modal; `dismissTo` pops back to the
                // already-mounted `(tabs)` route.
                router.dismissTo(item.href)
              }}
              style={fittedItemStyle(fit, index)}
            >
              {/* The lit entry's pill is the ONE sliding `SlidingGlassPill` behind the
                  row; here only the glyph and label cross-fade between the
                  muted face and `accentInk`, the accent that stays readable
                  in both themes on the pill's 20% amber wash (in light,
                  `primary` itself does not). */}
              <TabFace icon={Icon} label={t(`nav.${key}`)} active={isActive} labelSize={labelSize} />
            </NavItemLink>
          </Wrapper>
        )
      })}
      <BottomNavLabelProbe labels={labels} onWidth={onLabelWidth} testID="bottom-nav-label-probe" />
    </BottomNavCapsule>
  )
}

/** Glyph + label drawn twice, muted under lit, and the lit one's opacity is the cross-fade. */
export function TabFace({
  icon: Icon,
  label,
  active,
  labelSize,
}: {
  readonly icon: LucideIcon
  readonly label: string
  readonly active: boolean
  /** A size already fitted to the bar, the system's text size included (`fitBottomNav`); absent = the usual one. */
  readonly labelSize?: number
}): React.JSX.Element {
  const { colors, mode } = useTheme()
  const lit = useSharedValue<number>(active ? 1 : 0)
  const reduced = useReducedMotion()
  const litStyle = useAnimatedStyle(() => ({ opacity: lit.get() }))
  useEffect(() => {
    lit.set(timingTo(active ? 1 : 0, MOTION.crossFade.ms, reduced))
  }, [active, lit, reduced])
  // Same weight in both layers: they are stacked, so any width difference would double the text.
  const layer = (color: string): React.JSX.Element => (
    <>
      <Icon size={BOTTOM_NAV_ICON_SIZE} color={color} />
      <Text style={[pillStyles.label, { color }, labelSize === undefined ? null : { fontSize: labelSize }]} numberOfLines={1} allowFontScaling={labelSize === undefined}>
        {label}
      </Text>
    </>
  )
  return (
    <View style={pillStyles.face}>
      {layer(colors.foregroundMuted)}
      <Animated.View style={[StyleSheet.absoluteFill, pillStyles.face, litStyle]} pointerEvents="none">
        {layer(accentInk(mode))}
      </Animated.View>
    </View>
  )
}

const pillStyles = StyleSheet.create({
  face: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 },
  label: { fontSize: BOTTOM_NAV_LABEL_SIZE },
})
