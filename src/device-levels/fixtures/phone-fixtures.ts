// i18n-ok-file: sample text of the Row screenshots (planning#1524), as an Italian hub would send it; never shown to an operator
/**
 * The device kinds a phone list meets, in Italian, for the Row pictures and the compact specs: what the hub's Row
 * design carries for each (the tile's primary, a cover's three commands, the first slider as a stepper).
 */
import type { DeviceTile, TileAction } from "@dominevo/types/client";

import { tileOf } from "../../widgets/grid-presets/fixtures/fixture-tiles.js";
import { designOf, type DesignFixture } from "./row-fixtures.js";

export const LIGHT_ID = 301;
export const COVER_ID = 302;
export const CLIMATE_ID = 303;
export const LOCK_ID = 304;
export const SOCKET_ID = 305;
export const SPEAKER_ID = 306;
export const FAN_ID = 307;
export const SIREN_ID = 308;
export const VACUUM_ID = 309;
export const LONG_NAME_ID = 310;

/** The one the pictures draw offline. */
export const PHONE_OFFLINE_ID = SIREN_ID;

function action(id: TileAction["id"], label: string, confirm: TileAction["confirm"] = null): TileAction {
  return { id, label: { key: `spec.${id}`, params: {}, text: label }, confirm, needsInput: false, local: false };
}

const COVER_COMMANDS = [
  { key: "primary.cover.open", icon: "arrow-up", label: "Apri" },
  { key: "primary.cover.stop", icon: "square", label: "Ferma" },
  { key: "primary.cover.close", icon: "arrow-down", label: "Chiudi" },
];

const SETPOINT = { min: 5, max: 30, step: 0.5, unit: "°C" } as const;

export const PHONE_NAMES: Readonly<Record<number, string>> = {
  [LIGHT_ID]: "Luce vialetto",
  [COVER_ID]: "Tapparella stanza 1",
  [CLIMATE_ID]: "Termostato",
  [LOCK_ID]: "Porta principale",
  [SOCKET_ID]: "Presa stanza 3",
  [SPEAKER_ID]: "Cassa stanza 1",
  [FAN_ID]: "Ventilatore stanza 2",
  [SIREN_ID]: "Sirena esterna",
  [VACUUM_ID]: "Robot aspirapolvere",
  [LONG_NAME_ID]: "Luce soffitto stanza 1, parete nord",
};

const nameOf = (id: number): string => PHONE_NAMES[id] ?? "";

export const PHONE_TILES: Readonly<Record<number, DeviceTile>> = {
  [LIGHT_ID]: tileOf(LIGHT_ID, nameOf(LIGHT_ID), {
    icon: "lightbulb",
    tone: "warning",
    stateText: "Accesa",
    secondary: [{ type: "level", value: 60, step: 10 }],
    primary: action("turnOff", "Spegni"),
  }),
  [COVER_ID]: tileOf(COVER_ID, nameOf(COVER_ID), {
    icon: "blinds",
    tone: "info",
    stateText: "Aperta",
    secondary: [{ type: "position", value: 70, canStop: true }],
    primary: null,
  }),
  [CLIMATE_ID]: tileOf(CLIMATE_ID, nameOf(CLIMATE_ID), {
    icon: "thermometer",
    tone: "primary",
    stateText: "Riscaldamento",
    value: "20,9°C",
    secondary: [{ type: "setpoint", value: 19, ...SETPOINT }],
    primary: action("turnOff", "Spegni"),
  }),
  [LOCK_ID]: {
    ...tileOf(LOCK_ID, nameOf(LOCK_ID), { icon: "lock", tone: "success", stateText: "Chiusa a chiave", primary: action("unlock", "Sblocca", "unlock") }),
    state: "locked",
  },
  [SOCKET_ID]: tileOf(SOCKET_ID, nameOf(SOCKET_ID), { icon: "plug", tone: "info", stateText: "Accesa", primary: action("turnOff", "Spegni") }),
  [SPEAKER_ID]: tileOf(SPEAKER_ID, nameOf(SPEAKER_ID), {
    icon: "speaker",
    tone: "muted",
    stateText: "In pausa",
    secondary: [{ type: "level", value: 35, step: 5 }],
    primary: action("play", "Riproduci"),
  }),
  [FAN_ID]: tileOf(FAN_ID, nameOf(FAN_ID), {
    icon: "fan",
    tone: "muted",
    stateText: "Spento",
    secondary: [{ type: "speed", value: 0, steps: null }],
    primary: action("turnOn", "Accendi"),
  }),
  [SIREN_ID]: tileOf(SIREN_ID, nameOf(SIREN_ID), { icon: "siren", tone: "muted", stateText: "Spenta", primary: action("sound", "Suona") }),
  [VACUUM_ID]: tileOf(VACUUM_ID, nameOf(VACUUM_ID), { icon: "bot", tone: "muted", stateText: "In carica", primary: action("start", "Avvia") }),
  [LONG_NAME_ID]: tileOf(LONG_NAME_ID, nameOf(LONG_NAME_ID), {
    icon: "lightbulb",
    tone: "warning",
    stateText: "Accesa",
    secondary: [{ type: "level", value: 80, step: 10 }],
    primary: action("turnOff", "Spegni"),
  }),
};

const design = (id: number, shape: Parameters<typeof designOf>[2]): DesignFixture => designOf(id, nameOf(id), shape);

export const PHONE_DESIGNS: Readonly<Record<number, DesignFixture>> = {
  [LIGHT_ID]: design(LIGHT_ID, { primary: true, stepper: "level" }),
  // The hub gives a cover its three commands and its position as a stepper.
  [COVER_ID]: design(COVER_ID, { commands: COVER_COMMANDS, stepper: "position" }),
  [CLIMATE_ID]: design(CLIMATE_ID, { primary: true, valueHeadline: true, stepper: "setpoint", stepperRange: SETPOINT }),
  [LOCK_ID]: design(LOCK_ID, { primary: true }),
  [SOCKET_ID]: design(SOCKET_ID, { primary: true }),
  [SPEAKER_ID]: design(SPEAKER_ID, { primary: true, stepper: "level" }),
  [FAN_ID]: design(FAN_ID, { primary: true, stepper: "speed" }),
  [SIREN_ID]: design(SIREN_ID, { primary: true }),
  [VACUUM_ID]: design(VACUUM_ID, { primary: true }),
  [LONG_NAME_ID]: design(LONG_NAME_ID, { primary: true, stepper: "level" }),
};

export const PHONE_IDS: readonly number[] = [
  LIGHT_ID,
  COVER_ID,
  CLIMATE_ID,
  LOCK_ID,
  SOCKET_ID,
  SPEAKER_ID,
  FAN_ID,
  SIREN_ID,
  VACUUM_ID,
  LONG_NAME_ID,
];
