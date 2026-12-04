// Responsive custom tab bar ported from v1's app/(tabs)/_layout.tsx (now mounted from app/(app)/(tabs)/_layout.tsx). Uses
// expo-router/ui's headless Tabs primitives: a hidden <TabList> registers the
// routes (required for discovery + navigation), then we render our own nav UI
// driving <TabTrigger asChild> by route name.
//
// The Viewer's navigation is the floating bottom bar at EVERY width (cameras, library,
// grids, notifications, settings). The shell rail (apps, general settings, account) is
// `apps/ShellLayout`'s and sits outside this navigator.
import React, { useMemo } from 'react'
import { View, StyleSheet } from 'react-native'
import { Tabs, TabList, TabTrigger, TabSlot } from 'expo-router/ui'
import { usePathname } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTheme } from '../theme/theme-provider.js'
import type { ColorTokens } from '../theme/tokens.js'
import { routeItems } from './nav-items.js'
import { BottomNavBar, type NavItemWrapperProps } from './BottomNavBar.js'
import { BottomNavInsetProvider } from './bottom-nav-inset.js'
import { bottomNavFootprint } from './bottom-nav-metrics.js'
import { barKindForPath } from './bar-kind.js'

export function TabsNavigator() {
  const { colors } = useTheme()
  const styles = useMemo(() => createStyles(colors), [colors])
  const insets = useSafeAreaInsets()
  const pathname = usePathname()

  // The list pages wear the shell frame's top bar (`shell/ShellTopBar.tsx`), which carries the
  // avatar and the Activity state; the bottom capsule then gives up its Activity centre.
  const showRootBar = barKindForPath(pathname) === 'home'

  return (
    <Tabs style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Hidden TabList — expo-router needs it to discover + register routes. */}
      <TabList style={styles.hiddenTabList}>
        {routeItems.map(({ name, href, key }) => (
          <TabTrigger key={key} name={name} href={href} />
        ))}
      </TabList>

      <View style={styles.mainRow}>
        <BottomNavInsetProvider inset={bottomNavFootprint({ visible: true, insetBottom: insets.bottom })}>
          <View style={styles.column}>
            <TabSlot style={styles.content} />
          </View>
        </BottomNavInsetProvider>
      </View>

      {/* ── The bottom bar, at every width ──
          Extracted so the camera detail (a stacked route with no `<Tabs>` context) can
          draw the SAME bar. Inside `<Tabs>` the entries must be TabTriggers — that is
          what preserves per-tab state — so the bar is given that wrapper and told not to
          route itself. A glass capsule FLOATING over the screens (they scroll under it
          and pad themselves with `useBottomNavInset`), so it leaves the flow. */}
      <View style={styles.floatingBar} pointerEvents="box-none">
        <BottomNavBar
          pathname={pathname}
          insetBottom={insets.bottom}
          wrapperNavigates
          chrome={showRootBar ? 'nav' : 'full'}
          wrapItem={({ item, children }: NavItemWrapperProps) => (
            <TabTrigger name={item.name} asChild>
              {children}
            </TabTrigger>
          )}
        />
      </View>
    </Tabs>
  )
}

const createStyles = (_colors: ColorTokens) =>
  StyleSheet.create({
    container: {
      flex: 1,
    },
    hiddenTabList: {
      height: 0,
      overflow: 'hidden',
    },
    mainRow: {
      flex: 1,
      flexDirection: 'row',
      minHeight: 0,
    },
    floatingBar: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
    },
    column: {
      flex: 1,
      minWidth: 0,
      minHeight: 0,
    },
    content: {
      flex: 1,
      minWidth: 0,
      minHeight: 0,
    },
  })
