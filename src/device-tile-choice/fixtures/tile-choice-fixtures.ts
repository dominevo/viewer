// i18n-ok-file: sample text of specs and the Tile section screenshots (planning#1420); never shown to an operator
/**
 * A fan's tile choice and a cap client that answers like the hub's `device-tiles` for it, so the Tile section can be
 * specced and drawn with no hub. `setTileChoice` applies the patch the way the hub does and refuses an unknown key.
 */
import type { DeviceTile, TileChoice, TileChoiceOptions, TileChoicePatch, TileText } from '@dominevo/types/client'

import { tileAction, tileOf } from '../../widgets/grid-presets/fixtures/fixture-tiles.js'

export const FAN_ID = 101
export const FAN_NAME = 'Bedroom fan'

const text = (value: string): TileText => ({ key: `spec.${value}`, params: {}, text: value })

const FAN_OPTIONS: TileChoiceOptions = {
  deviceId: FAN_ID,
  stored: { primaryValue: 'value.speed', secondaryControls: ['speed', 'mode'] },
  stale: [],
  values: [
    { key: 'value.speed', label: text('Speed'), display: text('40%') },
    { key: 'value.mode', label: text('Mode'), display: text('auto') },
    { key: 'value.power', label: text('Power'), display: text('32 W') },
    { key: 'value.temperature', label: text('Temperature'), display: text('21°') },
  ],
  controls: [
    { id: 'power', kind: 'toggle', label: text('On / Off'), slots: ['primary'] },
    { id: 'oscillation', kind: 'toggle', label: text('Oscillation'), slots: ['primary'] },
    { id: 'speed', kind: 'stepper', label: text('Speed'), slots: ['secondary'] },
    { id: 'mode', kind: 'modes', label: text('Mode'), slots: ['secondary'] },
    { id: 'direction', kind: 'modes', label: text('Direction'), slots: ['secondary'] },
  ],
  automatic: {
    value: { key: 'value.speed', label: text('Speed'), display: text('40%') },
    primaryControl: { id: 'power', kind: 'toggle', label: text('On / Off'), slots: ['primary'] },
    secondaryControls: ['speed'],
  },
}

export function fanOptions(stored: TileChoice | null = FAN_OPTIONS.stored): TileChoiceOptions {
  return { ...FAN_OPTIONS, stored }
}

export const FAN_TILE: DeviceTile = {
  ...tileOf(FAN_ID, FAN_NAME, { stateText: 'On · 40%', value: '40%', primary: tileAction('Turn off'), icon: 'fan' }),
  kind: 'fan',
}

function applied(stored: TileChoice | null, patch: TileChoicePatch): TileChoice | null {
  const next: { primaryValue?: string; primaryControl?: string; secondaryControls?: readonly string[] } = { ...stored }
  if (patch.primaryValue === null) delete next.primaryValue
  else if (patch.primaryValue !== undefined) next.primaryValue = patch.primaryValue
  if (patch.primaryControl === null) delete next.primaryControl
  else if (patch.primaryControl !== undefined) next.primaryControl = patch.primaryControl
  if (patch.secondaryControls === null) delete next.secondaryControls
  else if (patch.secondaryControls !== undefined) next.secondaryControls = patch.secondaryControls
  return Object.keys(next).length === 0 ? null : next
}

export interface TileChoiceHubOptions {
  /** `null`: the hub answers that the device offers no choice. */
  readonly options?: TileChoiceOptions | null
  /** The read answers this as it is (an answer of another shape). */
  readonly raw?: unknown
  /** The hub has no `getTileChoice` (an older hub): the read throws. */
  readonly missing?: boolean
  /** The read never answers. */
  readonly hangs?: boolean
  /** `setTileChoice` throws. */
  readonly saveFails?: boolean
  /** `setTileChoice` applies the patch, then throws: the answer was lost on the way back. */
  readonly saveLosesAnswer?: boolean
  /** `setTileChoice` answers only when `releaseSaves()` is called. */
  readonly saveWaits?: boolean
  /** `getTiles` throws. */
  readonly tilesFail?: boolean
}

/** What a spec may flip while the hub is in use. */
export interface TileChoiceHubSwitches {
  /** From now on `getTileChoice` throws. */
  readsFail: boolean
  /** While true `setTileChoice` throws and applies nothing (starts as `saveFails`). */
  savesFail: boolean
}

export interface TileChoiceHubCalls {
  readonly reads: unknown[]
  readonly writes: unknown[]
  /** The `choice` of each write, in order. */
  readonly patches: TileChoicePatch[]
  readonly tileReads: unknown[]
}

export interface TileChoiceHub {
  readonly client: Record<string, unknown>
  readonly calls: TileChoiceHubCalls
  readonly switches: TileChoiceHubSwitches
  /** Lets every waiting `setTileChoice` answer (with `saveWaits`). */
  readonly releaseSaves: () => void
  /** Makes every waiting `setTileChoice` throw: the answer is lost after the hub applied it. */
  readonly failSaves: () => void
}

interface TilesAnswer {
  readonly unchanged: boolean
  readonly tiles: readonly DeviceTile[]
  readonly revision: string
}

const isPatchInput =(input: unknown): input is { readonly choice: TileChoicePatch } =>
  typeof input === 'object' && input !== null && 'choice' in input

export function tileChoiceHub(hubOptions: TileChoiceHubOptions = {}): TileChoiceHub {
  const calls: TileChoiceHubCalls = { reads: [], writes: [], patches: [], tileReads: [] }
  let held: TileChoiceOptions | null = hubOptions.options === undefined ? fanOptions() : hubOptions.options
  const switches: TileChoiceHubSwitches = { readsFail: false, savesFail: hubOptions.saveFails === true }
  const waiting: ((fails: boolean) => void)[] = []
  const client = {
    deviceTiles: {
      getTileChoice: {
        query: (input: unknown): Promise<unknown> => {
          calls.reads.push(input)
          if (hubOptions.raw !== undefined) return Promise.resolve(hubOptions.raw)
          if (hubOptions.hangs === true) return new Promise(() => undefined)
          if (switches.readsFail) return Promise.reject(new Error('hub down'))
          if (hubOptions.missing === true) return Promise.reject(new Error('No procedure found on path "deviceTiles.getTileChoice"'))
          return Promise.resolve(held)
        },
      },
      setTileChoice: {
        mutate: (input: unknown): Promise<TileChoiceOptions> => {
          calls.writes.push(input)
          if (switches.savesFail || held === null || !isPatchInput(input)) return Promise.reject(new Error('refused'))
          calls.patches.push(input.choice)
          held = { ...held, stored: applied(held.stored, input.choice) }
          if (hubOptions.saveLosesAnswer === true) return Promise.reject(new Error('socket hang up'))
          const answer = held
          if (hubOptions.saveWaits === true) {
            return new Promise((resolve, reject) => waiting.push((fails) => (fails ? reject(new Error('socket hang up')) : resolve(answer))))
          }
          return Promise.resolve(answer)
        },
      },
      getTiles: {
        query: (input: unknown): Promise<TilesAnswer> => {
          calls.tileReads.push(input)
          if (hubOptions.tilesFail === true) return Promise.reject(new Error('hub down'))
          return Promise.resolve({ unchanged: false, tiles: [FAN_TILE], revision: 'r' })
        },
      },
    },
  }
  const releaseSaves = (): void => {
    for (const release of waiting.splice(0)) release(false)
  }
  const failSaves = (): void => {
    for (const release of waiting.splice(0)) release(true)
  }
  return { client, calls, switches, releaseSaves, failSaves }
}
