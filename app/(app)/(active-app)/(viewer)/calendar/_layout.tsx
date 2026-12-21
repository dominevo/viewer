// The Calendar app (`/calendar`): the hub's calendars as a month / week / agenda / day view. Gated by `calendars.view`:
// without it the route never mounts and the person lands on the Library with "not available for your account".
import { Stack } from "expo-router";
import { FeatureRouteGate } from "../../../../../src/navigation/FeatureRouteGate";

export default function CalendarLayout() {
  return (
    <FeatureRouteGate feature="calendars.view">
      <Stack screenOptions={{ headerShown: false }} />
    </FeatureRouteGate>
  );
}
