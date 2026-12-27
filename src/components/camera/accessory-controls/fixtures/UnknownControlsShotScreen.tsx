// i18n-ok-file: dev-only screen for the unknown-state screenshots (planning#1465); neutral sample names, never shown to an operator
import React, { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { HeroAction, HeroControl } from "@dominevo/types";

import { ConnectionContext, type ConnectionContextValue } from "../../../../connection/ConnectionProvider.js";
import { HeroControlView } from "../../../../hero/HeroControlView.js";
import type { HeroCaller } from "../../../../hero/use-hero.js";
import { useTheme } from "../../../../theme/theme-provider.js";
import { SPACING, TYPOGRAPHY } from "../../../../theme/tokens.js";
import { BrightnessControl, FanControl, LockControl, SwitchControl, ClimateControl } from "../controls.js";
import { HumidifierControl, WaterHeaterControl } from "../controls-climate-family.js";
import { MediaPlayerControl, PetFeederControl, VacuumControl } from "../controls-lifecycle.js";
import { MotionTriggerToggle } from "../MotionTriggerToggle.js";

/** A device id is KNOWN when it is odd; every control is drawn once with each. */
const UNKNOWN_ID = 100;
const KNOWN_ID = 101;
const isKnown = (input: unknown): boolean =>
  typeof input === "object" && input !== null && "deviceId" in input && input.deviceId === KNOWN_ID;

type Handler = (input: unknown) => unknown;
const when = (known: unknown, unknown_: unknown): Handler => (input) => (isKnown(input) ? known : unknown_);

const RESPONSES: Readonly<Record<string, Handler>> = {
  "switch.getStatus": when({ on: true }, null),
  "brightness.getStatus": when({ level: 60 }, null),
  "fanControl.getStatus": (input) => ({ speed: isKnown(input) ? 40 : null, preset: "", availablePresets: [], direction: null, oscillating: null }),
  "humidifier.getStatus": (input) => ({
    on: isKnown(input) ? true : null, currentHumidity: isKnown(input) ? 45 : null, targetHumidity: isKnown(input) ? 50 : null,
    mode: null, availableModes: [], action: null, minHumidity: null, maxHumidity: null,
  }),
  "waterHeater.getStatus": (input) => ({
    currentTemp: isKnown(input) ? 52 : null, targetTemp: isKnown(input) ? 55 : null, operationMode: null,
    availableModes: [], away: isKnown(input) ? false : null, minTemp: null, maxTemp: null,
  }),
  "climateControl.getStatus": when({
    mode: "heat", availableModes: ["off", "heat", "cool"], fanMode: "", availableFanModes: [], preset: "", availablePresets: [],
    target: 21, targetLow: null, targetHigh: null, targetHumidity: null, currentTemp: 20, currentHumidity: null,
    swingVertical: null, swingHorizontal: null,
  }, null),
  "lockControl.getStatus": when({ state: "locked" }, null),
  "motionTrigger.getStatus": when({ enabled: true }, null),
  "mediaPlayer.getStatus": when({ state: "playing" }, {}),
  "vacuumControl.getStatus": when({ state: "cleaning", batteryLevel: 80 }, null),
  "petFeeder.getStatus": when({ feeding: false, foodLevel: 70, lowFood: false }, null),
};

function node(segments: readonly string[]): unknown {
  return new Proxy(() => undefined, {
    get(_t, prop): unknown {
      if (typeof prop !== "string" || prop === "then") return undefined;
      if ((prop === "query" || prop === "mutate") && segments.length >= 2) {
        const handler = RESPONSES[segments.join(".")];
        return (input: unknown) => Promise.resolve(handler === undefined ? null : handler(input));
      }
      return node([...segments, prop]);
    },
  });
}

// One documented type boundary: the real controller class is a socket owner; the fixture lends only what the
// status hooks read (`getSystem().trpcClient`).
const FIXTURE_CONNECTION = {
  controller: { getSystem: () => ({ trpcClient: node([]) }) },
  state: "connected",
  startingUp: false,
} as unknown as ConnectionContextValue;

const action = (id: string, label: string): HeroAction => ({
  id, label: { en: label, it: label }, icon: "power", call: { cap: "x", method: id, args: {} }, emphasis: "normal", confirm: null,
});
const toggle = (on: boolean | null): HeroControl => ({
  kind: "toggle", id: "own-power", label: { en: "Power", it: "Power" }, on, turnOn: action("on", "Turn on"), turnOff: action("off", "Turn off"),
});
const CALLER: HeroCaller = {
  pending: false, error: null, runAction: async () => undefined, runCall: async () => true, sendCall: async () => 'done',
  refresh: async () => undefined, runValue: async () => undefined,
};

interface Pair { readonly name: string; readonly draw: (id: number) => React.JSX.Element }
const PAIRS: readonly Pair[] = [
  { name: "Kitchen light (switch)", draw: (id) => <SwitchControl deviceId={id} online device={{ type: "light", role: null, name: "Kitchen light" }} /> },
  { name: "Hallway lamp (brightness)", draw: (id) => <BrightnessControl deviceId={id} online /> },
  { name: "Bedroom fan", draw: (id) => <FanControl deviceId={id} online /> },
  { name: "Humidifier", draw: (id) => <HumidifierControl deviceId={id} online /> },
  { name: "Water heater", draw: (id) => <WaterHeaterControl deviceId={id} online /> },
  { name: "Thermostat", draw: (id) => <ClimateControl deviceId={id} online /> },
  { name: "Hallway lock", draw: (id) => <LockControl deviceId={id} online /> },
  { name: "Motion trigger (icon)", draw: (id) => <MotionTriggerToggle deviceId={id} online iconOnly /> },
  { name: "Motion trigger (pill)", draw: (id) => <MotionTriggerToggle deviceId={id} online /> },
  { name: "Living room media", draw: (id) => <MediaPlayerControl deviceId={id} online /> },
  { name: "Vacuum", draw: (id) => <VacuumControl deviceId={id} online /> },
  { name: "Pet feeder", draw: (id) => <PetFeederControl deviceId={id} online /> },
  { name: "Hub power toggle", draw: (id) => <HeroControlView control={toggle(id === KNOWN_ID ? true : null)} locale="en" caller={CALLER} online /> },
];

function Cell({ label, children }: { readonly label: string; readonly children: React.ReactNode }): React.JSX.Element {
  const { colors } = useTheme();
  return (
    <View style={styles.cell}>
      <Text style={[styles.cellLabel, { color: colors.foregroundSubtle }]}>{label}</Text>
      <View style={styles.cellBody}>{children}</View>
    </View>
  );
}

/** The REAL accessory controls over a fixture client: each drawn unknown, then known. Opened only through `app/dev/unknown-controls.tsx`. */
export function UnknownControlsShotScreen(): React.JSX.Element {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  const { colors } = useTheme();
  return (
    <QueryClientProvider client={queryClient}>
      <ConnectionContext.Provider value={FIXTURE_CONNECTION}>
        <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.page}>
          {PAIRS.map((pair) => (
            <View key={pair.name} style={[styles.row, { borderBottomColor: colors.borderSubtle }]}>
              <Text style={[styles.name, { color: colors.foreground }]}>{pair.name}</Text>
              <Cell label="Unknown">{pair.draw(UNKNOWN_ID)}</Cell>
              <Cell label="Known">{pair.draw(KNOWN_ID)}</Cell>
            </View>
          ))}
        </ScrollView>
      </ConnectionContext.Provider>
    </QueryClientProvider>
  );
}

const styles = StyleSheet.create({
  page: { padding: SPACING.md, gap: SPACING.sm },
  row: { gap: SPACING.xs, paddingBottom: SPACING.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  name: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
  cell: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  cellLabel: { width: 64, fontSize: 11 },
  cellBody: { flex: 1, flexDirection: "row", alignItems: "center" },
});
