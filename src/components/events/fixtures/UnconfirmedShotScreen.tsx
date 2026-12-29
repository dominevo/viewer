// i18n-ok-file: dev-only screen for the unconfirmed-detections screenshots (planning#1377); neutral sample names, never shown to an operator
import React, { useState } from "react";
import { ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { ConnectionContext, type ConnectionContextValue } from "../../../connection/ConnectionProvider.js";
import { ClusterCard } from "../../../timeline/ClusterCard.js";
import { CAMERA_CARD_PARTS } from "../../camera/theater/camera-card-parts.js";
import { TimelineFilterPanel } from "../../camera/theater/TimelineFilterPanel.js";
import { ALL_BAR_KINDS } from "../../../timeline/activity-filter.js";
import type { ObjectEvent, PositionedCluster } from "../../../timeline/event-cluster.js";
import { TrackDetailView } from "../track/TrackDetailView.js";
import { EventTile } from "../gallery/EventTile.js";
import { NO_TILE_DETAILS } from "../gallery/events-gallery-layout.js";
import type { TrackSummary } from "../../../data/track-events.js";
import type { DiscardView } from "../../../../shared/events/events-discard.js";
import type { EventsTrackRow } from "../../../../shared/events/events-track-row.js";
import { useTheme } from "../../../theme/theme-provider.js";
import { SPACING } from "../../../theme/tokens.js";

export type UnconfirmedShotView = "timeline" | "filter" | "detail" | "library";

const KITCHEN = 101;
const YARD = 102;
const T0 = 1_787_000_000_000;

interface Fixture {
  readonly admin: boolean;
  readonly origin: string;
}

function hubNode(segments: readonly string[], fx: Fixture): unknown {
  const responses: Readonly<Record<string, unknown>> = {
    "auth.me": { id: "u1", username: "sample", isAdmin: fx.admin },
    "deviceManager.listAll": [
      { id: KITCHEN, name: "Kitchen", type: "Camera", isCamera: true, online: true, features: [] },
      { id: YARD, name: "Front yard", type: "Camera", isCamera: true, online: true, features: [] },
    ],
    "pipelineAnalytics.listDiscardedTrackMedia": [],
    "pipelineAnalytics.listTrackMedia": [],
  };
  return new Proxy(() => undefined, {
    get(_t, prop): unknown {
      if (typeof prop !== "string" || prop === "then") return undefined;
      if ((prop === "query" || prop === "mutate") && segments.length >= 2) {
        const key = segments.join(".");
        return () => (Object.prototype.hasOwnProperty.call(responses, key) ? Promise.resolve(responses[key]) : Promise.reject(new Error("NOT_FOUND")));
      }
      return hubNode([...segments, prop], fx);
    },
  });
}

// One documented type boundary: the controller class owns a socket; the fixture lends only what the hooks read.
function connectionFor(fx: Fixture): ConnectionContextValue {
  const system = {
    serverUrl: fx.origin, trpcClient: hubNode([], fx), token: "sample", isConnected: () => true, isReady: () => true,
    awaitReady: () => Promise.resolve(), awaitConnected: () => Promise.resolve(), subscribeConnectionEvents: () => () => undefined,
    subscribeEvent: () => () => undefined, connectionVersion: 1,
  };
  return {
    controller: { configuredServerUrl: fx.origin, getSystem: () => system },
    state: "connected",
    startingUp: false,
  } as unknown as ConnectionContextValue;
}

const NOTIFIED: DiscardView = { reason: "scored-below-threshold", bestScore: 0.52, appliedMinConfidence: 0.6, notified: true, collapsedCount: 1 };
const QUIET: DiscardView = { reason: "below-detector-floor", bestScore: 0.31, notified: false, collapsedCount: 1 };
const MANY: DiscardView = { reason: "scored-below-threshold", bestScore: 0.44, appliedMinConfidence: 0.6, notified: false, collapsedCount: 4 };

function event(id: string, minute: number, className: string, discard?: DiscardView): ObjectEvent {
  return { id, trackId: id, deviceId: KITCHEN, timestamp: T0 + minute * 60_000, className, ...(discard !== undefined ? { discard } : {}) };
}

function cluster(events: readonly ObjectEvent[], top: number): PositionedCluster {
  const first = events[0]!;
  return {
    id: first.id, events, carouselEvents: events, representative: first, anchorEvent: first, anchorMs: first.timestamp,
    importantEvent: first, classes: [first.className], labels: [], startMs: first.timestamp, endMs: first.timestamp, topPx: top, heightPx: 120,
  };
}

function timelineClusters(on: boolean): readonly PositionedCluster[] {
  const list = [
    cluster([event("101-a", 0, "person")], 0),
    cluster([event("101-b", 6, "person", NOTIFIED)], 1),
  ];
  return on
    ? [...list, cluster([event("101-c", 9, "person", MANY)], 2), cluster([event("101-d", 13, "dog", QUIET)], 3), cluster([event("101-e", 20, "car")], 4)]
    : [...list, cluster([event("101-e", 20, "car")], 4)];
}

function trackFor(discard: DiscardView): TrackSummary {
  return {
    trackId: "101-b", deviceId: KITCHEN, cameraName: "Kitchen", className: "person", firstSeen: T0 + 360_000, lastSeen: T0 + 372_000,
    state: "closed", active: false, zonesVisited: [], zoneNames: [], audioLabels: [], bestEventId: "101-b", discard,
  };
}

function libraryRow(id: number, className: string, discard?: DiscardView): EventsTrackRow {
  return {
    trackId: `${id}`, deviceId: id % 2 === 0 ? YARD : KITCHEN, cameraName: id % 2 === 0 ? "Front yard" : "Kitchen", className,
    firstSeen: T0 + id * 60_000, lastSeen: T0 + id * 60_000 + 8_000, state: "closed", active: false, zonesVisited: [], zoneNames: [],
    classes: [className], audioLabels: [], bestEventId: `${id}`, ...(discard !== undefined ? { discard } : {}),
  };
}

const noop = (): void => undefined;

function Content({ view, on, fx }: { readonly view: UnconfirmedShotView; readonly on: boolean; readonly fx: Fixture }): React.JSX.Element {
  const { colors } = useTheme();
  const cardWidth = Math.min(useWindowDimensions().width, 560) - SPACING.md * 2;
  if (view === "filter") {
    return (
      <TimelineFilterPanel
        filter={new Set(ALL_BAR_KINDS)} onToggleKind={noop} classes={["person", "dog", "car"]} classFilter={new Set()}
        onToggleClass={noop} onSetClasses={noop} onReset={noop} showUnconfirmed={on} onToggleUnconfirmed={noop} onClose={noop}
      />
    );
  }
  if (view === "detail") {
    return <View style={[styles.detail, { backgroundColor: colors.background }]}><TrackDetailView track={trackFor(on ? { ...MANY, collapsedCount: 3 } : NOTIFIED)} onSeek={noop} onClose={noop} /></View>;
  }
  if (view === "library") {
    const rows = [libraryRow(1, "person"), libraryRow(2, "person", NOTIFIED), ...(on ? [libraryRow(3, "dog", MANY), libraryRow(4, "car", QUIET)] : []), libraryRow(5, "car")];
    return (
      <View style={styles.grid}>
        {rows.map((row) => (
          <EventTile
            key={row.trackId} row={row} edge={140} imageUri={`${fx.origin}/${row.trackId}.png`} bearer={null} anchorMs={T0 + 3_600_000}
            details={NO_TILE_DETAILS} onPress={noop}
            chipOptions={{ labelMode: "icon", showAdminFlags: false, kindLabels: new Map(), iconIds: new Map(), locale: "en-GB", nowMs: T0 + 3_600_000 }}
          />
        ))}
      </View>
    );
  }
  return <View style={styles.list}>{timelineClusters(on).map((c) => <ClusterCard {...CAMERA_CARD_PARTS} key={c.id} cluster={c} width={cardWidth} paging onPress={noop} />)}</View>;
}

/** The REAL unconfirmed surfaces over a fixture client: no hub, no sign-in. Opened only through `app/dev/unconfirmed.tsx`. */
export function UnconfirmedShotScreen({ view, on, admin, origin }: {
  readonly view: UnconfirmedShotView; readonly on: boolean; readonly admin: boolean; readonly origin: string;
}): React.JSX.Element {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  const { colors } = useTheme();
  const [fx] = useState<Fixture>(() => ({ admin, origin }));
  const [connection] = useState(() => connectionFor(fx));
  return (
    <QueryClientProvider client={queryClient}>
      <ConnectionContext.Provider value={connection}>
        <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.page}>
          <Content view={view} on={on} fx={fx} />
        </ScrollView>
      </ConnectionContext.Provider>
    </QueryClientProvider>
  );
}

const styles = StyleSheet.create({
  page: { padding: SPACING.md, alignItems: "stretch" },
  list: { gap: SPACING.sm },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: SPACING.sm, justifyContent: "center" },
  detail: { width: "100%", maxWidth: 560, height: 900 },
});
