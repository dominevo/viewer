// The Calendar app (`/calendar`): the hub's calendars as a month / week / agenda / day view. Gated by `calendars.view`:
// without it the route never mounts and the person lands on the Library with "not available for your account".
// When the hub declares Calendar as a bundle (`rn-plugin`), a link here opens that app instead (NativeAppLinkGate).
import { Stack } from "expo-router";
import { NativeAppLinkGate } from "../../../../../src/apps/NativeAppLinkGate";
import { FeatureRouteGate } from "../../../../../src/navigation/FeatureRouteGate";

export default function CalendarLayout() {
  return (
    <FeatureRouteGate feature="calendars.view">
      <NativeAppLinkGate appId="calendar">
        <Stack screenOptions={{ headerShown: false }} />
      </NativeAppLinkGate>
    </FeatureRouteGate>
  );
}
