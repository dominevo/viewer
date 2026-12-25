/**
 * The hub's own projection, for specs: a device's status goes through the very functions the hub runs (hero model, tile,
 * Row design, tile choice), so keys, control ids and texts are the real ones. Specs only: the app never loads the full
 * types entry.
 */
import {
  buildHeroModel,
  mergeOwnTileChoice,
  projectDeviceDesign,
  projectDeviceDetail,
  projectDeviceTile,
  resolveDeviceTile,
  resolveTileText,
  tileChoiceOptions,
  type DeviceDesignResult,
} from '@dominevo/types'
import type { DeviceTile, TileChoice, TileChoiceOptions } from '@dominevo/types/client'

import { parseRowDesign } from '../device-levels/row-spec.js'
import { resolveRow } from '../device-levels/row-resolve.js'
import type { ReadValueResult, RowView } from '../device-levels/row-types.js'

const NOW = 1.7e12
const ENGLISH = (): undefined => undefined

export interface HubDevice {
  readonly id: number
  readonly name: string
  readonly type: string
  readonly role?: string
  /** The status of each capability, as its provider reports it. */
  readonly status: Readonly<Record<string, Readonly<Record<string, unknown>>>>
  /** The Row readings of the design, by id: value and unit. */
  readonly readings?: Readonly<Record<string, readonly [value: number, unit: string]>>
  /** The caller may only look. */
  readonly viewOnly?: boolean
  /** The choice made for everybody. */
  readonly household?: TileChoice
}

export interface HubAnswer {
  readonly tile: DeviceTile
  readonly design: DeviceDesignResult
  readonly options: TileChoiceOptions
}

/** What the hub answers about one device for a person with this choice of their own. */
export function hubAnswer(device: HubDevice, own?: TileChoice): HubAnswer {
  const caps = Object.keys(device.status)
  const canActuate = device.viewOnly !== true
  const model = buildHeroModel({
    device: { id: device.id, name: device.name, type: device.type, role: device.role ?? null, online: true },
    caps,
    features: [],
    slices: device.status,
    access: { canActuate },
    now: NOW,
    remoteCommands: null,
  })
  const context = { ref: { kind: 'device' as const, deviceId: device.id }, authority: device.id, at: NOW, talk: false }
  const stored = device.household ?? null
  const draft = tileChoiceOptions(model, context, stored)
  const said = <T extends { readonly label: Parameters<typeof resolveTileText>[0] }>(item: T) => ({ ...item, label: resolveTileText(item.label, ENGLISH) })
  const valueOf = (value: (typeof draft.values)[number]) => ({
    ...said(value),
    display: value.display === null ? null : resolveTileText(value.display, ENGLISH),
  })
  const { automatic } = draft
  const options: TileChoiceOptions = {
    ...draft,
    values: draft.values.map(valueOf),
    controls: draft.controls.map(said),
    automatic: {
      value: automatic.value === null ? null : valueOf(automatic.value),
      primaryControl: automatic.primaryControl === null ? null : said(automatic.primaryControl),
      secondaryControls: automatic.secondaryControls,
    },
  }
  const choice = own === undefined ? stored : mergeOwnTileChoice(own, stored, draft)
  const tile = resolveDeviceTile(projectDeviceTile(model, { ...context, choice }), ENGLISH)
  const design = projectDeviceDesign({
    deviceId: device.id,
    detail: projectDeviceDetail(model, tile, ENGLISH),
    wired: new Set(caps.flatMap((cap) => Object.keys(device.status[cap] ?? {}).map((path) => `${cap}/${path}`))),
    partIds: [],
    lookup: ENGLISH,
    canActuate,
  })
  return { tile, design, options }
}

function readingOf(device: HubDevice, key: string): ReadValueResult | null {
  const reading = device.readings?.[key]
  return reading === undefined ? null : { value: reading[0], quantity: null, display: { unit: reading[1], precision: 1 } }
}

/** The row this app draws from that answer. `ownValue`: the chosen value, as `useLevelData` hands it on. */
export function rowOfHub(device: HubDevice, own?: TileChoice, ownValue: string | undefined = own?.primaryValue): RowView {
  const { tile, design } = hubAnswer(device, own)
  const spec = parseRowDesign(design.design)
  if (spec === null) throw new Error('the hub design has no row')
  const values = new Map(Object.keys(device.readings ?? {}).map((key) => [key, readingOf(device, key)]))
  return resolveRow(spec, { ...design, tile, values, ...(ownValue === undefined ? {} : { ownValue }) })
}

/** The words of a row, headline first. */
export const wordsOf = (row: RowView): string => [row.value, ...row.state.map((part) => part.text)].filter((text) => text !== null).join(' · ')

interface ReadInput {
  readonly deviceIds: readonly number[]
  readonly choices?: readonly { readonly deviceId: number; readonly choice: TileChoice }[]
}

/** A cap client that answers the row's reads from the projection, each person's choice applied as the hub applies it. */
export function projectedHub(devices: readonly HubDevice[]): Record<string, unknown> {
  const find = (id: number): HubDevice | undefined => devices.find((d) => d.id === id)
  const answer = (input: ReadInput, id: number): HubAnswer | null => {
    const device = find(id)
    return device === undefined ? null : hubAnswer(device, input.choices?.find((c) => c.deviceId === id)?.choice)
  }
  return {
    deviceTiles: {
      getTiles: { query: async (input: ReadInput) => ({ unchanged: false, revision: 'r', tiles: input.deviceIds.map((id) => answer(input, id)?.tile ?? null) }) },
      getDeviceDesigns: {
        query: async (input: ReadInput) => ({
          designs: input.deviceIds.flatMap((id) => {
            const design = answer(input, id)?.design
            return design === undefined ? [] : [{ unchanged: false, deviceId: id, designVersion: 'v', ...design }]
          }),
          unavailable: input.deviceIds.filter((id) => find(id) === undefined),
          failed: [],
        }),
      },
      getOwnTileChoiceOptions: {
        query: async (input: { readonly deviceId: number }) => {
          const device = find(input.deviceId)
          return device === undefined ? null : hubAnswer(device).options
        },
      },
      readValues: {
        query: async (input: { readonly items: readonly { readonly deviceId: number; readonly cap: string; readonly path: string }[] }) => ({
          items: input.items.map((item) => {
            const device = find(item.deviceId)
            return device === undefined ? null : readingOf(device, item.path)
          }),
        }),
      },
    },
  }
}

const switchedOn = { on: true, lastChangedAt: 1 }
const read = <T extends object>(status: T): T & { readonly lastFetchedAt: number } => ({ ...status, lastFetchedAt: NOW })

/** Devices with real statuses. */
export const HUB_DEVICES = {
  plug: {
    id: 11,
    name: 'Kettle',
    type: 'switch',
    status: { switch: switchedOn, 'power-meter': read({ power: 8.2, energy: 0.12 }) },
    readings: { power: [8.2, 'W'], energy: [0.12, 'kWh'] },
  },
  light: { id: 12, name: 'Kitchen', type: 'light', status: { switch: switchedOn, brightness: { level: 40, lastChangedAt: 1 } } },
  pressure: {
    id: 13,
    name: 'Porch',
    type: 'sensor',
    role: 'pressure-sensor',
    status: { 'pressure-sensor': read({ pressure: 1013 }), 'temperature-sensor': read({ temperature: 21.5 }) },
  },
  unread: { id: 14, name: 'Attic', type: 'sensor', role: 'generic-sensor', status: { 'temperature-sensor': {} } },
  climate: {
    id: 15,
    name: 'Hall',
    type: 'sensor',
    role: 'temperature-sensor',
    status: { 'temperature-sensor': read({ temperature: 21.5 }), 'humidity-sensor': read({ humidity: 35 }) },
    readings: { humidity: [35, '%'] },
  },
} as const satisfies Readonly<Record<string, HubDevice>>

export const alarmIn = (state: string): HubDevice => ({
  id: 21,
  name: 'Alarm',
  type: 'alarm-panel',
  status: { 'alarm-panel': { state, availableModes: ['home', 'away', 'night'], codeRequired: false, lastChangedAt: NOW } },
})

export const vacuumIn = (state: string): HubDevice => ({
  id: 22,
  name: 'Robot',
  type: 'vacuum',
  status: {
    'vacuum-control': {
      state,
      batteryLevel: 80,
      fanSpeed: 'standard',
      availableFanSpeeds: ['quiet', 'standard'],
      progress: null,
      errorCode: null,
      errorLabel: null,
      lastChangedAt: NOW,
    },
  },
})

export const dishwasherIn = (state: 'running' | 'idle'): HubDevice => ({
  id: 23,
  name: 'Dishwasher',
  type: 'dishwasher',
  status: {
    dishwasher: {
      availability: 'available',
      state,
      operationState: state === 'running' ? 'Run' : 'Ready',
      program: 'Eco',
      selectedProgram: 'Eco',
      availablePrograms: ['Eco'],
      remaining: 3600,
      delayedStart: null,
      progress: 40,
      doorOpen: false,
      doorLocked: null,
      remoteStartAllowed: true,
      remoteControlActive: true,
      localControlActive: false,
      powerOn: true,
      powerState: null,
      filterCleaningDue: null,
      machineCareDue: null,
      machineCareRemainingRuns: null,
      halfLoad: null,
      hygienePlus: null,
      extraDry: null,
      intensiveZone: null,
      varioSpeedPlus: null,
      childLock: null,
      activeEvents: [],
      errorCode: null,
      errorLabel: null,
      lastFetchedAt: NOW,
    },
  },
})
