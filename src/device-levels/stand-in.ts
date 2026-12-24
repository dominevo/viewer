/**
 * A tile that stands in for a container (planning#1420): the hub answers a container's tile as its primary child's,
 * with `choiceFrom` naming the container whose choice it was drawn with. Every read and command about that tile hands
 * the value back unchanged; a tile without it sends what it always sent (the key is absent, never null).
 *
 * The design of such a row is the CHILD's, read with the container's choice, so it is asked by the child's id. The
 * hub's answer is keyed by device id: a device asked for itself and as someone's stand-in goes in separate calls.
 *
 * A person's own choice (planning#1543) goes with the ROW, and its entry is keyed by the id the call asks for: the
 * container for its tile, the child for its design.
 */
import type { DeviceTile, TileChoice } from '@dominevo/types/client'

/** What a row asks the hub's designs for: the device whose design it draws, and the container it stands in for. */
export interface StandIn {
  readonly device: number
  readonly choiceFrom: number
}

/** One design to read: for the row `pick`, the design of `device`, with the choice of `choiceFrom` when it stands in. */
export interface DesignAsk {
  readonly pick: number
  readonly device: number
  readonly choiceFrom?: number
}

export interface ChoiceFromField {
  readonly choiceFrom?: number
}

/** The `choiceFrom` a request about this tile carries: the tile's own, or no key at all. */
export function choiceOf(tile: DeviceTile): ChoiceFromField {
  return tile.choiceFrom === undefined ? {} : { choiceFrom: tile.choiceFrom }
}

/** The child the tile of `pick` stands in for, `null` when the tile is the pick's own. */
export function standInOf(pick: number, tile: DeviceTile): StandIn | null {
  if (tile.choiceFrom === undefined || tile.ref.kind !== 'device' || tile.ref.deviceId === pick) return null
  return { device: tile.ref.deviceId, choiceFrom: tile.choiceFrom }
}

/** The stand-ins among the tiles held, by row id. Empty while no tile says so. */
export function standInsOf(tiles: ReadonlyMap<number, DeviceTile> | undefined): ReadonlyMap<number, StandIn> {
  const out = new Map<number, StandIn>()
  tiles?.forEach((tile, pick) => {
    const standIn = standInOf(pick, tile)
    if (standIn !== null) out.set(pick, standIn)
  })
  return out
}

/** The device whose design the row `pick` draws. */
export function designDeviceOf(pick: number, standIns: ReadonlyMap<number, StandIn>): number {
  return standIns.get(pick)?.device ?? pick
}

/**
 * The asks in calls of at most `size`, no device twice in one call. With no stand-in this is the picks in order,
 * chunked, as it always was.
 */
export function designRounds(
  picks: readonly number[],
  standIns: ReadonlyMap<number, StandIn>,
  size: number,
): readonly (readonly DesignAsk[])[] {
  const rounds: DesignAsk[][] = []
  for (const pick of picks) {
    const standIn = standIns.get(pick)
    const ask: DesignAsk = standIn === undefined ? { pick, device: pick } : { pick, device: standIn.device, choiceFrom: standIn.choiceFrom }
    const free = rounds.find((round) => !round.some((other) => other.device === ask.device))
    if (free === undefined) rounds.push([ask])
    else free.push(ask)
  }
  return rounds.flatMap((round) => {
    const out: DesignAsk[][] = []
    for (let i = 0; i < round.length; i += size) out.push(round.slice(i, i + size))
    return out
  })
}

/** The `choiceFrom` map of one call (`{ child: container }`), `undefined` when none of its asks stands in. */
export function choiceMapOf(asks: readonly DesignAsk[]): Readonly<Record<string, number>> | undefined {
  const entries = asks.flatMap((ask) => (ask.choiceFrom === undefined ? [] : [[String(ask.device), ask.choiceFrom] as const]))
  return entries.length === 0 ? undefined : Object.fromEntries(entries)
}

/** The person's own choices, by the row they belong to. */
export type OwnChoices = ReadonlyMap<number, TileChoice>

export const NO_CHOICES: OwnChoices = new Map()

export interface ChoiceEntry {
  readonly deviceId: number
  readonly choice: TileChoice
}

export interface ChoicesField {
  readonly choices?: ChoiceEntry[]
}

/** The `choices` of one call, each keyed by the device it asks for; no key at all when none of its rows has one. */
export function choicesField(asks: readonly DesignAsk[], own: OwnChoices): ChoicesField {
  const choices = asks.flatMap((ask) => {
    const choice = own.get(ask.pick)
    return choice === undefined ? [] : [{ deviceId: ask.device, choice }]
  })
  return choices.length === 0 ? {} : { choices }
}

/** A stable key of the choices of these rows, for the reads: any change of a choice is another read. */
export function choicesKey(ids: readonly number[], own: OwnChoices): readonly (readonly unknown[])[] {
  return ids.flatMap((id) => {
    const choice = own.get(id)
    return choice === undefined ? [] : [[id, choice.primaryValue ?? null, choice.primaryControl ?? null, choice.secondaryControls ?? null]]
  })
}

/** A stable key of the stand-ins, for the designs query: it moves only when a row's stand-in does. */
export function standInsKey(standIns: ReadonlyMap<number, StandIn>): readonly (readonly number[])[] {
  return [...standIns.entries()].sort(([a], [b]) => a - b).map(([pick, s]) => [pick, s.device, s.choiceFrom])
}
