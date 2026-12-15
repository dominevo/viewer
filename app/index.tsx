// Auth gate. Branches on the persisted active-server state: loading spinner →
// login → redirect into the bottom-tab navigator. Relative imports (the `@v2/*`
// tsconfig alias is type-only; Metro resolves paths at runtime).
import { ActivityIndicator, View } from "react-native";
import { peekPendingDeepLinkHub } from "../src/navigation/pending-deep-link";
import { PendingLinkLanding } from "../src/navigation/PendingLinkLanding";
import { useServer } from "../src/app/ServerProvider";
import { useTheme } from "../src/theme/theme-provider";
import { isAdminFrame } from "../src/shell/admin-frame";
import { LoginScreen } from "../src/screens/LoginScreen";
import {
  HubSessionBootstrap,
  SessionExpired,
  canReuseHubSession,
  unauthenticatedGate,
} from "../src/auth/HubSessionBootstrap";

export default function Index() {
  const { loading, server, token } = useServer();
  const { colors } = useTheme();

  if (loading) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.background,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (!server || !token) {
    // Hub-served web build with no config yet: reuse the admin session
    // (httpOnly cookie → auth.exchangeSession) instead of asking the
    // operator to log in twice. Falls back to the login screen when the
    // exchange definitively fails.
    const gate = unauthenticatedGate({ adminFrame: isAdminFrame(), canReuse: canReuseHubSession(false) });
    if (gate === "bootstrap") {
      return <HubSessionBootstrap fallback={<LoginScreen />} />;
    }
    // Framed by the admin UI (also after the renewer signed the session out): never the login or
    // hub picker, a clear "session expired" state (planning#1055).
    if (gate === "expired") return <SessionExpired />;
    // A cold-start link that named its hub (`?hub=`) prefills the login with
    // it — a suggestion in an editable field, never a saved server.
    const linkHub = peekPendingDeepLinkHub();
    return linkHub !== null ? <LoginScreen initialServerUrl={linkHub} /> : <LoginScreen />;
  }

  // A cold start that was OPENING a deep link resumes it there — otherwise the default tab.
  // See src/navigation/pending-deep-link.ts.
  return <PendingLinkLanding />;
}
