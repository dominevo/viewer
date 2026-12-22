/** A device tile for specs and the grid screenshots: a light that is on, with no secondary control; override what a case needs. */
// i18n-ok-file: sample text of specs and the grid screenshots (planning#1431); never shown to an operator
import type {
  DeviceTile,
  TileAction,
  TileSecondary,
} from "@dominevo/types/client";
import { ICON_KEYS } from "@dominevo/types/client";

const text = (
  value: string,
): { key: string; params: Record<string, string>; text: string } => ({
  key: `spec.${value}`,
  params: {},
  text: value,
});

export function tileAction(label: string): TileAction {
  return {
    id: "turnOff",
    label: text(label),
    confirm: null,
    needsInput: false,
    local: false,
  };
}

export function tileOf(
  deviceId: number,
  name: string,
  overrides: {
    readonly secondary?: readonly TileSecondary[];
    readonly primary?: TileAction | null;
    readonly value?: string | null;
    readonly stateText?: string;
    readonly icon?: string;
    readonly tone?: DeviceTile["tone"];
  } = {},
): DeviceTile {
  return {
    v: 1,
    ref: { kind: "device", deviceId },
    authority: deviceId,
    kind: "light",
    role: "light",
    shape: "square",
    state: "on",
    tone: overrides.tone ?? "success",
    animation: "none",
    glyph: "light.light",
    icon: ICON_KEYS.find((key) => key === overrides.icon) ?? ICON_KEYS[0],
    iconOverridden: false,
    name,
    stateText: text(overrides.stateText ?? "On"),
    value:
      overrides.value === undefined || overrides.value === null
        ? null
        : text(overrides.value),
    stateAssumed: false,
    primary:
      overrides.primary === undefined
        ? tileAction("Turn off")
        : overrides.primary,
    primaryGated: false,
    secondary: overrides.secondary ?? [],
    guarded: false,
    talk: false,
    at: 0,
  };
}
