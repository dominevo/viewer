// Clean src root. The dominevo-only client owns the app shell; the legacy
// External hub polyfills/guards and legacy route tree were removed in the src
// restart. The Buffer entry polyfill (for some transitive deps) still lives in
// index.js. i18n is salvaged from v1 (self-contained: locales/ + expo-localization).
import "../src/app/i18n";
// Side effect: stamps the embed cache identity before the first render, so the
// warm-up and the real player agree on one cache entry. See the module.
import "../src/app/embed-cache-identity";
// Side effect: starts the persisted camera-prefs + grid reads immediately, so a
// screen never renders with a placeholder value it then has to correct. See
// the module for the mid-start stream swap that caused.
import "../src/app/prefs-warmup";
// Side effect: samples JS-thread stalls for the first seconds (one debug line).
import "../src/connection/boot-stall-probe-start";
// Side effect: decides the admin-frame mode from the URL before any route (or redirect that drops
// the query) runs. See the module.
import "../src/shell/admin-frame";
// Side effect: notes a page opened at the cameras, before the index redirect makes every launch look like one.
import "../src/apps/web-start";
import { Stack } from "expo-router";
import { installForegroundNotificationHandler } from "../src/notifications/foreground-handler";
import { NotificationRouting } from "../src/notifications/NotificationRouting";
import { CallRouting } from "../src/call/CallRouting";
import { RootProviders } from "../src/app/RootProviders";
import { WalkieAudioClaim } from "../src/intercom/WalkieAudioClaim";
import { useCallPushRefresh } from "../src/notifications/registration/use-call-push-refresh";
import { TopScreenCensus } from "../src/lib/use-camera-touch-census";

// Foreground banner + sound, installed once at module load (before any push can arrive).
installForegroundNotificationHandler();

export default function RootLayout() {
  // Here, not under the signed-in layout: what a sign-out owes a relay is paid while signed out.
  useCallPushRefresh();
  return (
    <RootProviders>
      <Stack screenOptions={{ headerShown: false }} />
      <NotificationRouting />
      <CallRouting />
      <WalkieAudioClaim />
      <TopScreenCensus />
    </RootProviders>
  );
}
