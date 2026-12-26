// i18n-ok-file: sample fixture text of the grid screenshots (planning#1431); never shown to an operator
/**
 * A cap client that answers the `deviceTiles` grid methods from fixtures, so the real list and editor can be drawn
 * with no hub and no account (`app/dev/grid-presets.tsx`). Neutral names, device ids from 101.
 */
import type { DeviceTile } from "@dominevo/types/client";

import type { GridPreset } from "../grid-preset-types.js";
import { tileAction, tileOf } from "./fixture-tiles.js";

export const LARGE_EXTENDED: GridPreset = {
  id: "grp_fixturelargeextended1",
  name: "Living room",
  title: "Ground floor",
  family: "large",
  density: "extended",
  cells: [
    { slot: 0, span: 2, deviceId: 101 },
    { slot: 2, span: 1, deviceId: 103, label: "Blind" },
    { slot: 3, span: 1, deviceId: 102 },
  ],
  version: 2,
  updatedAt: 1,
};

export const COMPACT_MEDIUM: GridPreset = {
  id: "grp_fixturecompactmedium",
  name: "Hallway",
  title: "Ground floor",
  family: "medium",
  density: "compact",
  cells: [
    { slot: 0, span: 1, deviceId: 101 },
    { slot: 1, span: 1, deviceId: 102 },
    { slot: 2, span: 2, deviceId: 103 },
  ],
  version: 1,
  updatedAt: 1,
};

export const FIXTURE_PRESETS: readonly GridPreset[] = [
  LARGE_EXTENDED,
  COMPACT_MEDIUM,
];

const TILES: Readonly<Record<number, DeviceTile>> = {
  101: tileOf(101, "Kitchen", {
    icon: "lightbulb",
    tone: "warning",
    value: "70%",
    stateText: "On \u00b7 70%",
    secondary: [{ type: "level", value: 70, step: 10 }],
  }),
  102: tileOf(102, "Room 2", {
    icon: "lightbulb-off",
    tone: "muted",
    stateText: "Off",
    primary: tileAction("Turn on"),
  }),
  103: tileOf(103, "Living room blind", {
    icon: "blinds",
    tone: "info",
    stateText: "Open \u00b7 20%",
    secondary: [{ type: "position", value: 20, canStop: true }],
  }),
};

function tilesFor(input: unknown): unknown {
  const ids =
    typeof input === "object" &&
    input !== null &&
    "deviceIds" in input &&
    Array.isArray(input.deviceIds)
      ? input.deviceIds
      : [];
  return {
    unchanged: false,
    tiles: ids.map((id) =>
      typeof id === "number" ? (TILES[id] ?? null) : null,
    ),
  };
}

/** The client the hooks call; every method resolves from the fixtures above. */
export function fixtureHubClient(): Record<string, unknown> {
  return {
    deviceTiles: {
      listGridPresets: { query: async () => ({ presets: FIXTURE_PRESETS }) },
      getGridPreset: { query: async () => ({ preset: LARGE_EXTENDED }) },
      getTiles: { query: async (input: unknown) => tilesFor(input) },
      saveGridPreset: {
        mutate: async () => ({ status: "ok", preset: LARGE_EXTENDED }),
      },
      deleteGridPreset: { mutate: async () => ({ deleted: true }) },
    },
  };
}
