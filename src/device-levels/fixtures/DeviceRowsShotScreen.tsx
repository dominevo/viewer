// i18n-ok-file: dev-only screen for the Row screenshots (planning#1422); sample names, never shown to an operator
import React, { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { SPACING } from "../../theme/tokens.js";
import { useTheme } from "../../theme/theme-provider.js";
import { DeviceRowList, type LevelListItem } from "../DeviceRowList.js";
import { LevelsFixtureHub } from "../level-client.js";
import { useLevelData } from "../use-level-data.js";
import { PHONE_DESIGNS, PHONE_IDS, PHONE_NAMES, PHONE_OFFLINE_ID, PHONE_TILES } from "./phone-fixtures.js";
import { UNIT_DESIGNS, UNIT_IDS, UNIT_NAMES, UNIT_TILES } from "./unit-fixtures.js";
import {
  BLIND_ID,
  DOOR_ID,
  HALL_ID,
  KITCHEN_ID,
  levelsClient,
  type LevelsClientOptions,
  LONG_ID,
  NO_LEVEL_ID,
  PLUG_ID,
} from "./row-fixtures.js";

const noop = (): void => undefined;

/** Which devices the screen draws: the first Row set, the kinds a phone list meets, or the rows made of the hub's units (both in Italian). */
export type ShotSet = "rows" | "phone" | "units";

const ITEMS: readonly LevelListItem[] = [
  { deviceId: KITCHEN_ID, name: "Kitchen", online: true, openLabel: "Open Kitchen", onOpen: noop },
  { deviceId: BLIND_ID, name: "Living room blind", online: true, openLabel: "Open Living room blind", onOpen: noop },
  { deviceId: DOOR_ID, name: "Front door", online: true, openLabel: "Open Front door", onOpen: noop },
  { deviceId: HALL_ID, name: "Hallway", online: true, openLabel: "Open Hallway", onOpen: noop },
  { deviceId: PLUG_ID, name: "Kitchen plug", online: false, openLabel: "Open Kitchen plug", onOpen: noop },
  { deviceId: LONG_ID, name: "Living room ceiling light, north wall", online: true, openLabel: "Open ceiling light", onOpen: noop },
  { deviceId: NO_LEVEL_ID, name: "Bedside lamp", online: true, openLabel: "Open Bedside lamp", onOpen: noop },
];

const PHONE_ITEMS: readonly LevelListItem[] = PHONE_IDS.map((deviceId) => {
  const name = PHONE_NAMES[deviceId] ?? "";
  return { deviceId, name, online: deviceId !== PHONE_OFFLINE_ID, openLabel: name, onOpen: noop };
});

const UNIT_ITEMS: readonly LevelListItem[] = UNIT_IDS.map((deviceId) => {
  const name = UNIT_NAMES[deviceId] ?? "";
  return { deviceId, name, online: true, openLabel: name, onOpen: noop };
});

const ITEMS_OF: Readonly<Record<ShotSet, readonly LevelListItem[]>> = { rows: ITEMS, phone: PHONE_ITEMS, units: UNIT_ITEMS };

const HUB_OF: Readonly<Record<ShotSet, LevelsClientOptions>> = {
  rows: {},
  phone: { designs: PHONE_DESIGNS, tiles: PHONE_TILES },
  units: { designs: UNIT_DESIGNS, tiles: UNIT_TILES },
};

function Rows({ width, items }: { readonly width: number | null; readonly items: readonly LevelListItem[] }): React.JSX.Element {
  const data = useLevelData(items.map((i) => i.deviceId));
  return (
    <View style={width === null ? styles.fill : { width }}>
      <DeviceRowList items={items} data={data} renderFallback={() => <View />} onOpenRemote={noop} />
    </View>
  );
}

/** The real Row list over fixture designs: no hub, no sign-in. Opened only through `app/dev/device-rows.tsx`. */
export function DeviceRowsShotScreen({
  width,
  pending = false,
  set = "rows",
}: {
  readonly width: number | null;
  /** The hub never answers: every row shows its placeholder. */
  readonly pending?: boolean;
  readonly set?: ShotSet;
}): React.JSX.Element {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  const [hub] = useState(
    () => levelsClient({ ...HUB_OF[set], designsHang: pending }).client,
  );
  const { colors } = useTheme();
  return (
    <QueryClientProvider client={queryClient}>
      <LevelsFixtureHub.Provider value={hub}>
        <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.page}>
          <Rows width={width} items={ITEMS_OF[set]} />
        </ScrollView>
      </LevelsFixtureHub.Provider>
    </QueryClientProvider>
  );
}

const styles = StyleSheet.create({
  page: { padding: SPACING.xl },
  fill: { width: "100%" },
});
