// Responsive custom tab bar ported from v1's app/(tabs)/_layout.tsx (now mounted from app/(app)/(active-app)/(viewer)/(tabs)/_layout.tsx). Uses
// expo-router/ui's headless Tabs primitives: a hidden <TabList> registers the
// routes (required for discovery + navigation), then we render our own nav UI
// driving <TabTrigger asChild> by route name.
//
// The Viewer's navigation is the floating bottom bar at EVERY width (cameras, library,
// grids, notifications, settings). The shell frame draws it (`shell/ShellBottomBar.tsx`) and
// switches tabs through `TabsSwitchBridge`, mounted here; the shell rail (apps, general
// settings, account) is `apps/ShellLayout`'s and sits outside this navigator.
import React, { useMemo } from 'react'
import { View, StyleSheet } from 'react-native'
import { Tabs, TabList, TabTrigger, TabSlot } from 'expo-router/ui'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTheme } from '../theme/theme-provider.js'
import type { ColorTokens } from '../theme/tokens.js'
import { routeItems } from './nav-items.js'
import { TabsSwitchBridge } from './TabsSwitchBridge.js'
import { ReadyViewHost } from '../live/ready-view/ReadyViewHost.js'
import { BottomNavInsetProvider } from './bottom-nav-inset.js'
import { bottomNavFootprint } from './bottom-nav-metrics.js'

export function TabsNavigator() {
  const { colors } = useTheme()
  const styles = useMemo(() => createStyles(colors), [colors])
  const insets = useSafeAreaInsets()

  return (
    <Tabs style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Hidden TabList — expo-router needs it to discover + register routes. */}
      <TabList style={styles.hiddenTabList}>
        {routeItems.map(({ name, href, key }) => (
          <TabTrigger key={key} name={name} href={href} />
        ))}
      </TabList>

      <TabsSwitchBridge />

      <View style={styles.mainRow}>
        <BottomNavInsetProvider inset={bottomNavFootprint({ visible: true, insetBottom: insets.bottom })}>
          <View style={styles.column}>
            <TabSlot style={styles.content} />
          </View>
        </BottomNavInsetProvider>
      </View>
      {/* Over the tabs' content and behind the camera page, which lets it through (`ready-view.ts`). */}
      <ReadyViewHost />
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
