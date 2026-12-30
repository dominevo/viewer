// Authenticated app group. A parent Stack (headerShown:false) that holds the
// bottom-tab navigator plus the stacked detail routes (camera/[id], grid/[id],
// grid/[id]/edit) so they PUSH OVER the tabs instead of being swapped by the
// headless Tabs <TabSlot>. The single ConnectionProvider lives here so every
// screen in the group — tabs AND detail — shares one connection. Auth guard is
// lifted here from the old tabs layout: no active server/token → back to login.
import { AccountSyncBridge } from "../../src/account/AccountSyncBridge";
import { ExampleWidgetSeeder } from "../../src/widgets/ExampleWidgetSeeder";
import { useMemo } from "react";
import { Redirect, Stack, useGlobalSearchParams, usePathname } from "expo-router";
import { useTheme } from "../../src/theme/theme-provider";
import { themeStatusBarStyle } from "../../src/app/status-bar-options";
import { useServer } from "../../src/app/ServerProvider";
import { PendingLinkSpent, useStashAtGate } from "../../src/navigation/PendingLinkLanding";
import { HubParamOffer } from "../../src/navigation/HubParamOffer";
import { ConnectionProvider } from "../../src/connection/ConnectionProvider";
import { RingPassConnection } from "../../src/call/RingPassConnection";
import { HubConnectionOverlay } from "../../src/components/HubConnectionOverlay";
import { FirstConnectOverlay } from "../../src/components/FirstConnectOverlay";
import { PaletteUnknownNote } from "../../src/components/PaletteUnknownNote";
import { AppPhaseTracer } from "../../src/connection/AppPhaseTracer";
import { useLiveInvalidation } from '../../src/data/use-live-invalidation';
import { useResumeReconcile } from '../../src/data/use-resume-reconcile';
import { useCameras } from '../../src/data/use-cameras';
import { SnapshotOverviewProvider } from '../../src/data/SnapshotOverviewProvider';
import { useAppForeground } from '../../src/hooks/use-screen-active';
import {
  LastCameraWatcher,
  ReopenLastCameraBridge,
} from '../../src/navigation/LastCameraBridge';
import { OnDemandPlayerPlace } from '../../src/shell/OnDemandPlayerPlace';
import { DeviceCardSheetHost } from '../../src/device-embed/DeviceCardSheetHost';
import { AppHost } from '../../src/apps/AppHost';
import { AssistantConsentHost } from '../../src/assistant/AssistantConsentHost';
import { KitPhotoHost } from '../../src/plugins/KitPhotoHost';
import { ShellLayout } from '../../src/apps/ShellLayout';
import { useLivePlaneQuestion } from '../../src/connection/live-plane/use-live-plane-question';
import { LiveLogShipping } from '../../src/app/LiveLogShipping';
import { DeviceEnrollmentProvider } from '../../src/device-cert/DeviceEnrollmentProvider';
import { PushHubClientBridge } from "../../src/notifications/registration/PushHubClientBridge";
import { PersonalDeviceBridge } from "../../src/personal-device/PersonalDeviceBridge";
import { AppBuildsBridge } from "../../src/plugins/AppBuildsBridge";
import { ShareIntakeBridge } from "../../src/share/ShareIntakeBridge";
import { useActivityHost } from '../../src/activity/use-activity-host';
import { useWatchFavouritesSync } from '../../src/watch-probe/use-watch-favourites-sync';
import { useWatchAutoPair } from '../../src/watch-probe/use-watch-auto-pair';

/**
 * Renders nothing; it exists so the hub's device events drive the query cache
 * instead of every hook polling for the same news. Must sit INSIDE
 * `ConnectionProvider` (it needs the live connection) and outside the screens
 * (it must be mounted exactly once).
 */
function LiveInvalidationBridge(): null {
  useLiveInvalidation()
  return null
}

/**
 * The Activity centre's list, kept true to the hub: binds the store to the
 * active server, reconciles its exports and re-asks on resume. Mounted once.
 */
function ActivityHostBridge(): null {
  useActivityHost()
  return null
}

/** The Apple Watch's favourites and the phone's are one list; mounted once (planning#1242 S2). */
function WatchFavouritesBridge(): null {
  useWatchFavouritesSync()
  return null
}

/** Whether this hub offers the live connection of its own, asked before the first view (planning#1368). */
function LivePlaneBridge(): null {
  useLivePlaneQuestion()
  return null
}

/** The Apple Watch gets its own hub credential without anyone asking; mounted once (planning#1242). */
function WatchPairingBridge(): null {
  useWatchAutoPair()
  return null
}

/**
 * The other half of the same job: events only reach a client that is AWAKE and
 * connected. A suspended app hears nothing, so on resume — and on every
 * transport recovery — the volatile device state is re-asked once instead of
 * waiting up to five minutes for the reconcile poll. See
 * `src/data/resume-reconcile.ts` for what it touches and why.
 */
function ResumeReconcileBridge(): null {
  useResumeReconcile()
  return null
}

/**
 * One snapshot-freshness poll for the whole authenticated app.
 *
 * Mounted here rather than per-screen because snapshots render in seven places
 * across different route subtrees, and a surface with no frame identity gets a
 * permanently stable URL — which, since `expo-image` never revalidates, is a
 * thumbnail frozen until its disk-cache entry is evicted. One place to mount,
 * one small RPC, every surface covered.
 */
function SnapshotOverviewBridge({ children }: { children: React.ReactNode }) {
  const { data: cameras } = useCameras({ includeHidden: true })
  const foreground = useAppForeground()
  const deviceIds = useMemo(() => (cameras ?? []).map((c) => c.id), [cameras])
  return (
    <SnapshotOverviewProvider
      deviceIds={deviceIds}
      enabled={deviceIds.length > 0 && foreground}
    >
      {children}
    </SnapshotOverviewProvider>
  )
}

export default function AppLayout() {
  const { mode } = useTheme();
  const {
    server,
    token,
    sessionToken,
    initialCandidates,
    initialPinnedRouteUrl,
    onEndpointsDiscovered,
    onProfileAddress,
    renewSession,
    attachSystem,
    getLiveToken,
    refreshCredential,
    personEpoch,
  } = useServer();
  const serverUrl = server?.serverUrl;

  // Seed the race with the last session's cached hub endpoints (LAN-first) plus
  // the configured URL; fall back to just the configured URL on a first launch.
  // MEMOISED so re-probing (which updates `endpoints` but NOT `initialCandidates`
  // / `onEndpointsDiscovered`) does not rebuild the config → does not tear down
  // the transport. The live controller grows its own candidate set internally.
  // Seeded with the SESSION token, not the live one: an hourly renewal (D812)
  // swaps the token on the live System in place and must not redial.
  const pathname = usePathname();
  const params = useGlobalSearchParams();
  const config = useMemo(
    () =>
      serverUrl
        ? {
            serverUrl,
            token: sessionToken ?? undefined,
            getLiveToken,
            refreshCredential,
            candidates:
              initialCandidates.length > 0 ? [...initialCandidates] : [serverUrl],
            pinnedRouteUrl: initialPinnedRouteUrl,
            onEndpointsDiscovered,
            onProfileAddress,
          }
        : null,
    [serverUrl, sessionToken, getLiveToken, refreshCredential, initialCandidates, initialPinnedRouteUrl, onEndpointsDiscovered, onProfileAddress],
  );

  const connected = Boolean(server && token && config);
  // Preserve the URL this cold start was OPENING (a notification tap, a
  // Universal Link) across the auth gate — the index resumes it after login
  // instead of defaulting to /cameras. Stashed during render on purpose: this
  // subtree unmounts with the Redirect, there is no later lifecycle moment.
  // A layout that was connected and signed out does not stash. See
  // src/navigation/pending-deep-link.ts.
  useStashAtGate(connected, `${pathname}${searchQueryString(params)}`);
  if (!server || !token || !config) {
    return <Redirect href="/" />;
  }

  // KEYED by server: a switch to another saved hub unmounts the whole
  // connected subtree — the controller and its WebSocket, every live player,
  // every bridge — and mounts it fresh against the new hub. And by PERSON:
  // another sign-in on the same hub comes with a query client of its own
  // (src/app/use-person-client.ts), and a mounted query keeps the client it
  // started with. A token renewal changes neither.
  return (
    <ConnectionProvider
      key={`${server.id}:${String(personEpoch)}`}
      config={config}
      onUnauthorized={() => void renewSession('unauthorized')}
      attachSystem={attachSystem}
    >
      <AppPhaseTracer />
      <PendingLinkSpent />
      <LiveLogShipping />
      <HubParamOffer href={`${pathname}${searchQueryString(params)}`} params={params} />
      <LiveInvalidationBridge />
      <ResumeReconcileBridge />
      <ActivityHostBridge />
      <WatchFavouritesBridge />
      <WatchPairingBridge />
      <LivePlaneBridge />
      <PushHubClientBridge />
      {/* A doorbell call's pass is asked over this connection (planning#1756). */}
      <RingPassConnection />
      <PersonalDeviceBridge />
      <ShareIntakeBridge />
      <AppBuildsBridge />
      {/* "Reopen the last camera": one bridge maintains the memory as the
          operator navigates, the other spends it once at launch. Mounted here
          because both must exist exactly once and the reopen needs the camera
          list — it refuses a camera that is gone or disabled. See
          `src/navigation/last-camera.ts`. */}
      <LastCameraWatcher />
      <ReopenLastCameraBridge />
      {/* Account settings (per user, per hub): local changes go to the hub
          from wherever they were made, other devices' changes arrive on
          resume and every minute in the foreground. */}
      <AccountSyncBridge />
      <ExampleWidgetSeeder />
      <DeviceEnrollmentProvider>
      <SnapshotOverviewBridge>
        {/* The shell (rail + content box). The content box is the positioned
            parent the navigator and the on-demand player share, so the overlay
            can be absolutely placed over whatever route is mounted. One extra
            View above the <Stack>, which re-parents no screen — the thing that matters, since re-parenting a route is what
            remounts the WebRTC sessions inside it. */}
        <ShellLayout
          overlays={
            <>
          {/* AFTER the frame, so paint order puts it over every route —
              including the stacked ones, which are presented over the tabs.
              What fills it is `pointerEvents="box-none"`, so the routes
              underneath keep receiving every touch the panel does not take.

              Unaffected by `freezeOnBlur` above: that option governs SCREENS,
              and this is not one — it is a sibling of the navigator, so no
              screen lifecycle reaches it and it cannot be frozen behind a
              stacked route. That is the same property that makes it survive
              navigation at all. */}
          <OnDemandPlayerPlace />
          {/* The device sheet, same reason as the player above it: the card
              is a document, and the route popping must not throw it away.
              Paint order puts it over routes; the connection note stays
              above this so a dead hub is still the top layer. */}
          <DeviceCardSheetHost />
          {/* Launch resolution and its cover. The framed apps themselves are a layer of the active-app base screen. */}
          <AppHost />
          {/* The assistant's consent sheet, once for every app that asks (planning#1520). Being here costs nothing:
              it draws nothing until an app asks, and until an app uses the assistant or its page opens it only
              remembers who is signed in (no engine loaded, no store read, no timer, no log line). Its unmount is
              what ends the shell's AI engines, when something had started them. */}
          <AssistantConsentHost />
          {/* The camera's screen and the page that shrinks a photo, for every app that lets the person add one
              (planning#1665). Draws nothing until one is added. */}
          <KitPhotoHost />
          {/* THE hub-connection status, once for the whole app and over
              every route (after the player host in paint order). Screens
              keep their content and never render a connection state of their
              own — see src/components/HubConnectionOverlay.tsx. */}
          <HubConnectionOverlay />
          <FirstConnectOverlay />
          <PaletteUnknownNote />
          {/* Reads the hub connection, so it lives inside ConnectionProvider (planning#1418 put it at the root and every screen crashed). */}
            </>
          }
        >
          {/* The shell's own navigator: its screens are the child apps (the Viewer is one) and, from C3, the
              shell's pages. */}
          <Stack
            screenOptions={{
              headerShown: false,
              freezeOnBlur: false,
              statusBarStyle: themeStatusBarStyle(mode),
            }}
          />
        </ShellLayout>
      </SnapshotOverviewBridge>
      </DeviceEnrollmentProvider>
    </ConnectionProvider>
  );
}

/** Rebuild the query string a deep link carried; empty when none. */
function searchQueryString(params: Record<string, string | string[] | undefined>): string {
  const pairs: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    for (const v of Array.isArray(value) ? value : [value]) {
      pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(v)}`);
    }
  }
  return pairs.length > 0 ? `?${pairs.join("&")}` : "";
}
