// i18n-ok-file: sample text of the Row specs and screenshots (planning#1539, planning#1540), as an Italian hub would send it; never shown to an operator
/**
 * Tiles that carry the units of a row (`tile.rowActions`), as the hub's `projectRowActions` emits them: the kinds whose
 * state is unknown (both directions, no primary), and media players with and without a remote, in the hub's present
 * unit order and in the coming one that marks the volume parts `keep`.
 */
import type { DeviceTile, TileActionId, TileConfirm } from "@dominevo/types/client";

import { tileOf } from "../../widgets/grid-presets/fixtures/fixture-tiles.js";
import { designOf, type DesignFixture } from "./row-fixtures.js";

type RowUnit = NonNullable<DeviceTile["rowActions"]>[number];
type RowPart = RowUnit["parts"][number];
type RowAction = Extract<RowPart, { type: "action" }>;

const words = (text: string): RowAction["label"] => ({ key: `spec.${text}`, params: {}, text });

export function runPart(action: TileActionId, icon: RowAction["icon"], label: string, confirm: TileConfirm | null = null): RowAction {
  return { type: "action", command: { via: "run", action }, label: words(label), icon, confirm, needsInput: false };
}

export function controlPart(control: string, icon: RowAction["icon"], label: string): RowAction {
  return { type: "action", command: { via: "control", control }, label: words(label), icon, confirm: null, needsInput: false };
}

export function volumePart(value: number | null): RowPart {
  return {
    type: "stepper",
    command: { via: "run", action: "setLevel" },
    value,
    min: 0,
    max: 100,
    step: 10,
    unit: "%",
    minus: { label: words("Meno"), icon: "minus" },
    plus: { label: words("Più"), icon: "plus" },
  };
}

export function mutePart(on: boolean | null): RowPart {
  const side = (operand: "on" | "off", icon: RowAction["icon"], label: string): Omit<RowAction, "type"> => ({
    command: { via: "control", control: "volume.mute", operand },
    label: words(label),
    icon,
    confirm: null,
    needsInput: false,
  });
  return { type: "toggle", on, turnOn: side("on", "volume-x", "Silenzia"), turnOff: side("off", "volume-2", "Riattiva audio") };
}

/** The mute of a player that does not report whether it is muted: one momentary action. */
export const MUTE_ONCE = controlPart("volume.mute", "volume-x", "Silenzia");

export const PLAY = runPart("play", "play", "Riproduci");
export const PAUSE = runPart("pause", "pause", "Pausa");
const POWER_ON = runPart("turnOn", "power", "Accendi");
const POWER_OFF = runPart("turnOff", "power-off", "Spegni");

const SKIP: RowUnit = {
  id: "skip",
  parts: [controlPart("playback.previous", "skip-back", "Precedente"), controlPart("playback.next", "skip-forward", "Successivo")],
};

/** The units of a player as the hub sends them now: `last` puts the volume unit at the end. */
export function mediaUnits(lead: readonly RowPart[], volume: number | null, order: "first" | "last" = "last"): readonly RowUnit[] {
  const own: RowUnit = { id: "setLevel", parts: [volumePart(volume), mutePart(false)] };
  const rest: readonly RowUnit[] = [{ id: "play", parts: lead }, SKIP];
  return order === "first" ? [own, ...rest] : [...rest, own];
}

/** The coming hub: the stepper and the mute are kept, each a unit of its own. */
export function mediaUnitsKept(lead: readonly RowPart[], volume: number | null): readonly RowUnit[] {
  return [
    { id: "setLevel", keep: true, parts: [volumePart(volume)] },
    { id: "volume.mute", keep: true, parts: [mutePart(false)] },
    { id: "play", parts: lead },
    SKIP,
  ];
}

export const U_LIGHT_ID = 401;
export const U_SIREN_ID = 402;
export const U_CLIMATE_ID = 403;
export const U_LOCK_ID = 404;
export const U_COVER_ID = 405;
export const U_ALARM_ID = 406;
export const K_LIGHT_ID = 407;
export const M_REMOTE_ID = 408;
export const M_PLAIN_ID = 409;
export const M_OFF_ID = 410;
export const M_UNKNOWN_ID = 411;
export const JAMMED_ID = 412;
/** An unknown player whose hub sends no volume unit (no level to set). */
export const M_UNKNOWN_BARE_ID = 413;

export const UNIT_NAMES: Readonly<Record<number, string>> = {
  [U_LIGHT_ID]: "Kitchen",
  [U_SIREN_ID]: "Garden siren",
  [U_CLIMATE_ID]: "Hallway",
  [U_LOCK_ID]: "Back door",
  [U_COVER_ID]: "Living room blind",
  [U_ALARM_ID]: "House alarm",
  [K_LIGHT_ID]: "Kitchen",
  [M_REMOTE_ID]: "Living room TV",
  [M_PLAIN_ID]: "Kitchen speaker",
  [M_OFF_ID]: "Bedroom TV",
  [M_UNKNOWN_ID]: "Office TV",
  [JAMMED_ID]: "Side door",
  [M_UNKNOWN_BARE_ID]: "Attic TV",
};

interface UnitTile {
  readonly kind: DeviceTile["kind"];
  readonly state: string;
  readonly icon: string;
  readonly stateText: string;
  readonly tone?: DeviceTile["tone"];
  readonly value?: string;
  readonly units?: readonly RowUnit[];
  readonly secondary?: DeviceTile["secondary"];
  readonly primary?: DeviceTile["primary"];
  readonly remote?: true;
}

export function unitTile(id: number, t: UnitTile): DeviceTile {
  const base = tileOf(id, UNIT_NAMES[id] ?? "", {
    icon: t.icon,
    tone: t.tone ?? "muted",
    stateText: t.stateText,
    value: t.value ?? null,
    secondary: t.secondary ?? [],
    primary: t.primary ?? null,
  });
  return {
    ...base,
    kind: t.kind,
    state: t.state,
    ...(t.units === undefined ? {} : { rowActions: t.units }),
    ...(t.remote === undefined ? {} : { remote: t.remote }),
  };
}

const UNKNOWN = { state: "unknown", stateText: "Stato sconosciuto" } as const;
const lead = (id: string, ...parts: readonly RowPart[]): readonly RowUnit[] => [{ id, parts }];
const level = (value: number): DeviceTile["secondary"] => [{ type: "level", value, step: 10 }];

function primaryOf(id: TileActionId, label: string): NonNullable<DeviceTile["primary"]> {
  return { id, label: words(label), confirm: null, needsInput: false, local: false };
}

export const JAMMED_UNITS_NOW: readonly RowUnit[] = lead("lock", runPart("retry", "refresh-cw", "Riprova"));
export const JAMMED_UNITS_COMING: readonly RowUnit[] = lead(
  "lock",
  runPart("lock", "lock", "Blocca"),
  runPart("unlock", "lock-open", "Sblocca", "unlock"),
);

export const UNIT_TILES: Readonly<Record<number, DeviceTile>> = {
  // The hub still sends a level unit beside the pair: the last level it was told, or none.
  [U_LIGHT_ID]: unitTile(U_LIGHT_ID, {
    ...UNKNOWN,
    kind: "light",
    icon: "lightbulb",
    secondary: level(60),
    units: [...lead("turnOn", POWER_ON, POWER_OFF), { id: "setLevel", parts: [volumePart(60)] }],
  }),
  [U_SIREN_ID]: unitTile(U_SIREN_ID, {
    ...UNKNOWN,
    kind: "siren",
    icon: "siren",
    units: lead("sound", runPart("sound", "volume-2", "Suona"), runPart("silence", "volume-x", "Silenzia")),
  }),
  [U_CLIMATE_ID]: unitTile(U_CLIMATE_ID, { ...UNKNOWN, kind: "climate", icon: "thermometer", units: lead("turnOn", POWER_ON, POWER_OFF) }),
  [U_LOCK_ID]: unitTile(U_LOCK_ID, {
    ...UNKNOWN,
    kind: "lock",
    icon: "lock",
    units: [
      ...lead("lock", runPart("lock", "lock", "Blocca"), runPart("unlock", "lock-open", "Sblocca", "unlock")),
      { id: "latch", parts: [controlPart("lock.open", "door-open", "Apri scrocco")] },
    ],
  }),
  [U_COVER_ID]: unitTile(U_COVER_ID, { ...UNKNOWN, kind: "cover", icon: "blinds" }),
  [U_ALARM_ID]: unitTile(U_ALARM_ID, {
    ...UNKNOWN,
    kind: "alarm",
    icon: "shield",
    units: lead(
      "armAway",
      runPart("armAway", "shield", "Fuori casa"),
      runPart("armHome", "house", "In casa"),
      runPart("armNight", "moon", "Notte"),
      runPart("disarm", "shield-off", "Disinserisci"),
    ),
  }),
  [K_LIGHT_ID]: unitTile(K_LIGHT_ID, {
    kind: "light",
    state: "on",
    tone: "warning",
    icon: "lightbulb",
    stateText: "Accesa",
    secondary: level(60),
    primary: primaryOf("turnOff", "Spegni"),
  }),
  [M_REMOTE_ID]: unitTile(M_REMOTE_ID, {
    kind: "media",
    state: "playing",
    tone: "primary",
    icon: "tv",
    stateText: "In riproduzione",
    secondary: level(35),
    primary: primaryOf("pause", "Pausa"),
    units: mediaUnits([PAUSE], 35),
    remote: true,
  }),
  [M_PLAIN_ID]: unitTile(M_PLAIN_ID, {
    kind: "media",
    state: "paused",
    icon: "speaker",
    stateText: "In pausa",
    secondary: level(35),
    primary: primaryOf("play", "Riproduci"),
    units: mediaUnits([PLAY], 35),
  }),
  [M_OFF_ID]: unitTile(M_OFF_ID, {
    kind: "media",
    state: "off",
    icon: "tv",
    stateText: "Spento",
    primary: primaryOf("turnOn", "Accendi"),
    units: [{ id: "turnOn", parts: [POWER_ON] }, { id: "setLevel", parts: [volumePart(null), mutePart(false)] }],
    remote: true,
  }),
  [M_UNKNOWN_ID]: unitTile(M_UNKNOWN_ID, {
    ...UNKNOWN,
    kind: "media",
    icon: "tv",
    secondary: level(35),
    units: mediaUnits([PLAY, PAUSE], 35, "first"),
    remote: true,
  }),
  [M_UNKNOWN_BARE_ID]: unitTile(M_UNKNOWN_BARE_ID, {
    ...UNKNOWN,
    kind: "media",
    icon: "tv",
    units: [{ id: "play", parts: [PLAY, PAUSE] }],
    remote: true,
  }),
  [JAMMED_ID]: unitTile(JAMMED_ID, {
    kind: "lock",
    state: "jammed",
    tone: "danger",
    icon: "lock",
    stateText: "Bloccata",
    units: JAMMED_UNITS_COMING,
  }),
};

const nameOf = (id: number): string => UNIT_NAMES[id] ?? "";
const PRIMARY = { primary: true } as const;
const WITH_LEVEL = { primary: true, stepper: "level" } as const;

export const UNIT_DESIGNS: Readonly<Record<number, DesignFixture>> = {
  [U_LIGHT_ID]: designOf(U_LIGHT_ID, nameOf(U_LIGHT_ID), WITH_LEVEL),
  [U_SIREN_ID]: designOf(U_SIREN_ID, nameOf(U_SIREN_ID), PRIMARY),
  [U_CLIMATE_ID]: designOf(U_CLIMATE_ID, nameOf(U_CLIMATE_ID), { primary: true, valueHeadline: true }),
  [U_LOCK_ID]: designOf(U_LOCK_ID, nameOf(U_LOCK_ID), PRIMARY),
  [U_COVER_ID]: designOf(U_COVER_ID, nameOf(U_COVER_ID), {
    commands: [
      { key: "primary.cover.open", icon: "arrow-up", label: "Apri" },
      { key: "primary.cover.stop", icon: "square", label: "Ferma" },
      { key: "primary.cover.close", icon: "arrow-down", label: "Chiudi" },
    ],
  }),
  [U_ALARM_ID]: designOf(U_ALARM_ID, nameOf(U_ALARM_ID), PRIMARY),
  [K_LIGHT_ID]: designOf(K_LIGHT_ID, nameOf(K_LIGHT_ID), WITH_LEVEL),
  [M_REMOTE_ID]: designOf(M_REMOTE_ID, nameOf(M_REMOTE_ID), WITH_LEVEL),
  [M_PLAIN_ID]: designOf(M_PLAIN_ID, nameOf(M_PLAIN_ID), WITH_LEVEL),
  [M_OFF_ID]: designOf(M_OFF_ID, nameOf(M_OFF_ID), WITH_LEVEL),
  [M_UNKNOWN_ID]: designOf(M_UNKNOWN_ID, nameOf(M_UNKNOWN_ID), WITH_LEVEL),
  [M_UNKNOWN_BARE_ID]: designOf(M_UNKNOWN_BARE_ID, nameOf(M_UNKNOWN_BARE_ID), PRIMARY),
  [JAMMED_ID]: designOf(JAMMED_ID, nameOf(JAMMED_ID), PRIMARY),
};

export const UNIT_IDS: readonly number[] = [
  U_LIGHT_ID,
  U_SIREN_ID,
  U_CLIMATE_ID,
  U_LOCK_ID,
  U_COVER_ID,
  U_ALARM_ID,
  JAMMED_ID,
  K_LIGHT_ID,
  M_REMOTE_ID,
  M_PLAIN_ID,
  M_OFF_ID,
  M_UNKNOWN_ID,
  M_UNKNOWN_BARE_ID,
];
