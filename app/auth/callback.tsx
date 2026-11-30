// `/auth/callback?code=…&state=…` — where the hub's own sign-in page sends the
// hosted viewer back (a viewer on a foreign origin; see src/auth/web-handoff.ts).
// OUTSIDE the (app) auth group: it must render while signed out.
import { WebAuthCallbackScreen } from "../../src/screens/WebAuthCallbackScreen";

export default function WebAuthCallbackRoute() {
  return <WebAuthCallbackScreen />;
}
