// i18n-ok-file: sample text of specs and the Row screenshots (planning#1422); never shown to an operator
/**
 * Designs, tiles and a cap client that answer like the hub's `device-tiles` for a few neutral devices, so the Row can
 * be specced and drawn with no hub. The trees mirror what `projectDeviceDesign` emits for the Row level.
 */
import type {
  DeviceTile,
  TileChoiceOptions,
  WidgetCommand,
  WidgetControl,
  WidgetDesign,
  WidgetNode,
} from "@dominevo/types/client";

import { tileAction, tileOf } from "../../widgets/grid-presets/fixtures/fixture-tiles.js";

export interface DesignFixture {
  readonly design: WidgetDesign;
  readonly commands: Readonly<Record<string, WidgetCommand>>;
  readonly controls: Readonly<Record<string, WidgetControl>>;
}

const keep = { keep: true } as const;

/** The range of a stepper that is not a percentage (a setpoint). */
export interface StepperRange {
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly unit: string;
}

const PERCENT: StepperRange = { min: 0, max: 100, step: 1, unit: "%" };

const slider = (type: string, range: StepperRange | undefined): WidgetControl => ({
  kind: "slider",
  valueBind: `tile.secondary.${type}.value`,
  ...(range ?? { ...PERCENT, buttonStep: 10 }),
  command: { ref: { kind: "device", deviceId: 0 }, action: "setLevel" },
});

function button(bind: string, icon: { key?: string; bind?: string }, label: { text?: string; bind?: string }): WidgetNode {
  return {
    kind: "button",
    action: "device.run",
    bind,
    pad: "s",
    slot: "action",
    ...keep,
    child: {
      kind: "row",
      space: "xs",
      align: "center",
      children: [
        { kind: "icon", size: "m", ...icon, ...keep },
        { kind: "text", size: "s", lines: 1, ...label, ...keep },
      ],
    },
  };
}

export interface RowShape {
  /** Buttons bound to `commands.<key>`, with their icon and label. */
  readonly commands?: readonly { readonly key: string; readonly icon: string; readonly label: string }[];
  /** The tile's own primary button. */
  readonly primary?: boolean;
  /** A stepper over a tile slider of this type. */
  readonly stepper?: string;
  /** The stepper's own range and unit; a percentage moved by 10 when absent. */
  readonly stepperRange?: StepperRange;
  /** The headline is a reading (a sensor): its `tile.value` has a slot. */
  readonly valueHeadline?: boolean;
  /** A reading (a `device` source key) drawn in the state strip. */
  readonly segment?: string;
}

function rowTree(shape: RowShape): WidgetNode {
  const state: WidgetNode[] = [
    { kind: "text", bind: "tile.stateText", size: "s", ink: "muted", lines: 1, ...keep },
  ];
  // The hub repeats the stepper's value in the state only under a state headline (a value headline already says it).
  if (shape.stepper !== undefined && shape.valueHeadline !== true) {
    state.push({ kind: "value", bind: `tile.secondary.${shape.stepper}.value`, unit: "%", size: "s", ink: "muted", priority: 1 });
  }
  if (shape.segment !== undefined) {
    state.push({ kind: "value", bind: shape.segment, size: "s", ink: "muted", priority: 2 });
  }
  return {
    kind: "row",
    align: "center",
    space: "s",
    pad: "s",
    children: [
      { kind: "icon", bind: "tile.icon", size: "m", ink: "tone", slot: "icon", ...keep },
      {
        kind: "column",
        grow: true,
        ...keep,
        children: [
          { kind: "text", bind: "design.name", size: "s", weight: "medium", lines: 1, shrink: true, slot: "name" },
          { kind: "row", space: "xs", slot: "state", ...keep, children: state },
        ],
      },
      ...(shape.valueHeadline === true
        ? [{ kind: "text" as const, bind: "tile.value", size: "m" as const, weight: "semibold" as const, lines: 1, slot: "value" as const, ...keep }]
        : []),
      ...(shape.commands ?? []).map((c) => button(`commands.${c.key}`, { key: c.icon }, { text: c.label })),
      ...(shape.primary === true ? [button("tile.primary", { bind: "tile.primary.id" }, { bind: "tile.primary.label" })] : []),
      ...(shape.stepper !== undefined
        ? [{ kind: "controls" as const, bind: `controls.extra.${shape.stepper}`, size: "s" as const, priority: 10, slot: "action" as const }]
        : []),
    ],
  };
}

export function designOf(deviceId: number, name: string, shape: RowShape, extras: { readonly confirmKeys?: readonly string[] } = {}): DesignFixture {
  const commands: Record<string, WidgetCommand> = {};
  for (const c of shape.commands ?? []) {
    const confirm = extras.confirmKeys?.includes(c.key) === true;
    commands[c.key] = {
      ref: { kind: "device", deviceId },
      action: confirm ? "device.open" : `control:${c.key.replace(/^primary\./, "")}`,
      ...(confirm ? { confirm: "garage-open" as const } : {}),
    };
  }
  const controls: Record<string, WidgetControl> = {};
  if (shape.stepper !== undefined) controls[`extra.${shape.stepper}`] = slider(shape.stepper, shape.stepperRange);
  const design: WidgetDesign = {
    version: 2,
    id: `device-${deviceId}`,
    name,
    place: "home",
    families: ["row"],
    sources:
      shape.segment !== undefined
        ? [{ key: shape.segment, kind: "device", deviceId, cap: "temperature-sensor", path: "celsius", label: "Temperature" }]
        : [],
    style: { category: "light" },
    sizes: { row: rowTree(shape) },
    tap: "open-device",
    minRenderer: 1,
  };
  return { design, commands, controls };
}

export const KITCHEN_ID = 201;
export const BLIND_ID = 202;
export const DOOR_ID = 203;
export const HALL_ID = 204;
export const PLUG_ID = 205;
export const LONG_ID = 206;
/** A dimmable light that reports no level: its Row has no stepper. */
export const NO_LEVEL_ID = 207;

const turnOff = tileAction("Turn off");

export const FIXTURE_TILES: Readonly<Record<number, DeviceTile>> = {
  [KITCHEN_ID]: tileOf(KITCHEN_ID, "Kitchen", {
    icon: "lightbulb",
    tone: "warning",
    stateText: "On · 60%",
    secondary: [{ type: "level", value: 60, step: 10 }],
    primary: { ...turnOff, id: "turnOff", label: { key: "x", params: {}, text: "Off" } },
  }),
  [BLIND_ID]: tileOf(BLIND_ID, "Living room blind", {
    icon: "blinds",
    tone: "info",
    stateText: "Open · 20%",
    secondary: [{ type: "position", value: 20, canStop: true }],
    primary: null,
  }),
  [DOOR_ID]: {
    ...tileOf(DOOR_ID, "Front door", { icon: "lock", tone: "success", stateText: "Locked", primary: null }),
    state: "locked",
    primary: {
      id: "unlock",
      label: { key: "x", params: {}, text: "Unlock" },
      confirm: "unlock",
      needsInput: false,
      local: false,
    },
  },
  [HALL_ID]: tileOf(HALL_ID, "Hallway", { icon: "thermometer", tone: "muted", stateText: "Normal", value: "21.5°C", primary: null }),
  [PLUG_ID]: tileOf(PLUG_ID, "Kitchen plug", { icon: "plug", tone: "muted", stateText: "Off", primary: tileAction("On") }),
  [LONG_ID]: tileOf(LONG_ID, "Living room ceiling light, north wall", {
    icon: "lightbulb",
    tone: "warning",
    stateText: "On · 80%",
    secondary: [{ type: "level", value: 80, step: 10 }],
  }),
  [NO_LEVEL_ID]: tileOf(NO_LEVEL_ID, "Bedside lamp", {
    icon: "lightbulb",
    tone: "warning",
    stateText: "On",
    secondary: [{ type: "level", value: null, step: 10 }],
    primary: { ...turnOff, id: "turnOff", label: { key: "x", params: {}, text: "Off" } },
  }),
};

const PRIMARY_ONLY: RowShape = { primary: true };

export const FIXTURE_DESIGNS: Readonly<Record<number, DesignFixture>> = {
  [KITCHEN_ID]: designOf(KITCHEN_ID, "Kitchen", { primary: true, stepper: "level" }),
  [BLIND_ID]: designOf(BLIND_ID, "Living room blind", {
    commands: [
      { key: "primary.cover.open", icon: "arrow-up", label: "Open" },
      { key: "primary.cover.stop", icon: "square", label: "Stop" },
      { key: "primary.cover.close", icon: "arrow-down", label: "Close" },
    ],
  }),
  [DOOR_ID]: designOf(DOOR_ID, "Front door", PRIMARY_ONLY),
  [HALL_ID]: designOf(HALL_ID, "Hallway", { valueHeadline: true }),
  [PLUG_ID]: designOf(PLUG_ID, "Kitchen plug", PRIMARY_ONLY),
  [LONG_ID]: designOf(LONG_ID, "Living room ceiling light, north wall", { primary: true, stepper: "level" }),
  [NO_LEVEL_ID]: designOf(NO_LEVEL_ID, "Bedside lamp", { primary: true, stepper: "level" }),
};

export interface LevelsClientCalls {
  readonly designs: number[][];
  /** The whole input of each getDeviceDesigns call, in order. */
  readonly designInputs: unknown[];
  readonly tiles: number[][];
  /** The whole input of each getTiles call, in order. */
  readonly tileInputs: unknown[];
  readonly runs: unknown[];
  readonly controls: unknown[];
}

export interface LevelsClientOptions {
  readonly designs?: Readonly<Record<number, DesignFixture>>;
  readonly tiles?: Readonly<Record<number, DeviceTile>>;
  /** Device ids the hub answers `failed` for. */
  readonly failed?: readonly number[];
  /** A getDeviceDesigns call rejects. */
  readonly designsReject?: boolean;
  /** getDeviceDesigns never answers (the first answer is still pending). */
  readonly designsHang?: boolean;
  /** The first N getDeviceDesigns calls reject, then it answers (a hub that comes back). */
  readonly designsRejectFirst?: number;
  /** What one getDeviceDesigns call does, by its input: answer (default), reject, or never answer. */
  readonly designsFor?: (input: unknown) => "ok" | "reject" | "hang";
  /** A getTiles call for these ids rejects. */
  readonly tilesRejectFor?: (ids: readonly number[], input: unknown) => boolean;
  /** What readValues does: answer (default), never answer, or reject. */
  readonly readings?: "ok" | "hang" | "reject";
  /** What run / runControl answer. `refused` is the hub's `stale`, `denied` its `no-access`. */
  /** What getOwnTileChoiceOptions answers by device id; absent = a hub without the method. */
  readonly ownOptions?: (deviceId: number) => TileChoiceOptions | null | Promise<TileChoiceOptions | null>;
  readonly runResult?: "ok" | "refused" | "denied" | "pending" | "throw" | "hang" | Error;
}

interface RunAnswer {
  readonly status: string;
  readonly tile: null;
  readonly pending: boolean;
  readonly reason?: string;
}

function runAnswer(result: LevelsClientOptions["runResult"]): RunAnswer | Promise<RunAnswer> {
  if (result instanceof Error) throw result;
  if (result === "throw") throw new Error("socket hang up");
  // A send the hub has not answered yet: the row stays in its pending look.
  if (result === "hang") return new Promise(() => undefined);
  if (result === "refused") return { status: "refused", reason: "stale", tile: null, pending: false };
  if (result === "denied") return { status: "refused", reason: "no-access", tile: null, pending: false };
  return { status: "ok", tile: null, pending: result === "pending" };
}

function idsOf(input: unknown): number[] {
  if (typeof input !== "object" || input === null || !("deviceIds" in input) || !Array.isArray(input.deviceIds)) return [];
  return input.deviceIds.filter((id): id is number => typeof id === "number");
}

/** The cap client the Row hooks call, answering from the fixtures and recording what it was asked. */
export function levelsClient(options: LevelsClientOptions = {}): { readonly client: Record<string, unknown>; readonly calls: LevelsClientCalls } {
  const designs = options.designs ?? FIXTURE_DESIGNS;
  const tiles = options.tiles ?? FIXTURE_TILES;
  const failed = options.failed ?? [];
  const calls: LevelsClientCalls = { designs: [], designInputs: [], tiles: [], tileInputs: [], runs: [], controls: [] };
  const client: Record<string, unknown> = {
    deviceTiles: {
      getDeviceDesigns: {
        query: async (input: unknown) => {
          const ids = idsOf(input);
          calls.designs.push(ids);
          calls.designInputs.push(input);
          const fate = options.designsFor?.(input) ?? "ok";
          if (options.designsHang === true || fate === "hang") return new Promise(() => undefined);
          if (fate === "reject") throw new Error("hub down");
          if (options.designsReject === true || calls.designs.length <= (options.designsRejectFirst ?? 0)) throw new Error("hub down");
          return {
            designs: ids.flatMap((id) => {
              const fixture = designs[id];
              return fixture === undefined || failed.includes(id)
                ? []
                : [{ unchanged: false, deviceId: id, designVersion: `v-${id}`, ...fixture }];
            }),
            unavailable: ids.filter((id) => designs[id] === undefined && !failed.includes(id)),
            failed: ids.filter((id) => failed.includes(id)),
          };
        },
      },
      getTiles: {
        query: async (input: unknown) => {
          const ids = idsOf(input);
          calls.tiles.push(ids);
          calls.tileInputs.push(input);
          if (options.tilesRejectFor?.(ids, input) === true) throw new Error("hub down");
          return { unchanged: false, tiles: ids.map((id) => tiles[id] ?? null), revision: "r" };
        },
      },
      getOwnTileChoiceOptions: {
        query: async (input: unknown) => {
          if (options.ownOptions === undefined) throw new Error('No procedure found on path "deviceTiles.getOwnTileChoiceOptions"');
          const id = typeof input === "object" && input !== null && "deviceId" in input ? Number(input.deviceId) : 0;
          return options.ownOptions(id);
        },
      },
      readValues: {
        query: async (input: unknown) => {
          if (options.readings === "hang") return new Promise(() => undefined);
          if (options.readings === "reject") throw new Error("hub down");
          const items = (input as { items?: unknown[] }).items ?? [];
          return { items: items.map(() => ({ value: 19.2, quantity: "temperature", display: { unit: "\u00b0C", precision: 1 } })) };
        },
      },
      run: {
        mutate: async (input: unknown) => {
          calls.runs.push(input);
          return runAnswer(options.runResult);
        },
      },
      runControl: {
        mutate: async (input: unknown) => {
          calls.controls.push(input);
          return runAnswer(options.runResult);
        },
      },
    },
  };
  return { client, calls };
}
