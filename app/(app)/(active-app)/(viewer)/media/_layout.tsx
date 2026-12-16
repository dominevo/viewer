// The media surface (the media addon's shell app, `/media`). Gated by the
// `media.library` feature: without it the route never mounts and the person
// lands on the Library with "not available for your account".
// When the hub declares Media as a plugin app, a link here opens that app instead (MediaPluginGate).
import { Stack } from "expo-router";
import { FeatureRouteGate } from "../../../../../src/navigation/FeatureRouteGate";
import { MediaPluginGate } from "../../../../../src/plugins/MediaPluginGate";

export default function MediaLayout() {
  return (
    <FeatureRouteGate feature="media.library">
      <MediaPluginGate>
        <Stack screenOptions={{ headerShown: false }} />
      </MediaPluginGate>
    </FeatureRouteGate>
  );
}
