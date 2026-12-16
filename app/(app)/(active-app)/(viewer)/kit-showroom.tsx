// Development-only page of the plugin kit's components in every state (planning#1178); a release build redirects away.
import { Redirect } from "expo-router";
import { KitShowroomScreen } from "../../../../src/plugins/kit-showroom/KitShowroomScreen";

export default function KitShowroomRoute() {
  if (!__DEV__) return <Redirect href="/" />;
  return <KitShowroomScreen />;
}
