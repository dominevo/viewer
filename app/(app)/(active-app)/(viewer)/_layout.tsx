// The Viewer: one child app of the shell. A Stack (headerShown:false) that holds the bottom-tab navigator plus the
// stacked detail routes (camera/[id], grid/[id], ...) so they PUSH OVER the tabs instead of being swapped by the
// headless Tabs <TabSlot>. The providers, the auth gate and the shell chrome live in the shell layout above (`../_layout.tsx`).
import { useState } from "react";
import { Platform } from "react-native";
import { Stack } from "expo-router";
import { useTheme } from "../../../../src/theme/theme-provider";
import { themeStatusBarStyle } from "../../../../src/app/status-bar-options";
import { STACKED_ROUTE_OPTIONS, createPageOptions, stackedRouteNames } from "../../../../src/navigation/stacked-route-options";

export default function ViewerLayout() {
  const { mode, colors } = useTheme();
  const [pageOptions] = useState(createPageOptions);
  return (
    <Stack
      screenOptions={({ route, navigation }) => ({
        headerShown: false,
        // The stacked routes are presented OVER the tabs (contained transparent), so the tab screen underneath stays
        // visible. react-native-screens freezes a blurred screen by default, which showed the camera list alive and
        // stale behind them.
        freezeOnBlur: false,
        // The default bar for every route under the tabs follows the theme; the wall and the camera fill mode override it.
        statusBarStyle: themeStatusBarStyle(mode),
        // Only iOS presents a page outside the stack; a page opened over a camera stays in it.
        ...(Platform.OS === "ios" ? pageOptions(navigation.getState(), route.key, colors.background) : null),
      })}
    >
      {/* Declared HERE, so a route has its presentation on its first render: set from inside the page it arrived one
          render late, and a camera opened over another was a sheet of the system (`stacked-route-options.ts`). */}
      {stackedRouteNames().map((name) => (
        <Stack.Screen key={name} name={name} options={STACKED_ROUTE_OPTIONS[name]} />
      ))}
    </Stack>
  );
}
