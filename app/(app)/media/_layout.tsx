// The media surface (the media addon's shell app, `/media`). Gated by the
// `media` viewer feature: without it the route never mounts and the person
// lands on the Library with "not available for your account".
import { Stack } from "expo-router";
import { FeatureRouteGate } from "../../../src/navigation/FeatureRouteGate";

export default function MediaLayout() {
  return (
    <FeatureRouteGate feature="media">
      <Stack screenOptions={{ headerShown: false }} />
    </FeatureRouteGate>
  );
}
