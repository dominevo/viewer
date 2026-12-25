// i18n-ok-file: sample text of the device sheet's screenshots (planning#1543); never shown to an operator
/**
 * Four neutral devices and a cap client that answers like the hub's `device-tiles` for a person's own choice: a chosen
 * value comes back as `tile.value`, and a choice with no other control leaves the stepper out of the design.
 */
import type { DeviceTile, TileChoice, TileChoiceOptions, TileText } from '@dominevo/types/client'

import { designOf, type DesignFixture } from '../../../../device-levels/fixtures/row-fixtures.js'
import type { AccessoryPanelDevice } from '../../../../accessories/accessory-panel-rows.js'
import { tileAction, tileOf } from '../../../../widgets/grid-presets/fixtures/fixture-tiles.js'

export const LIGHT_ID = 401
export const BLIND_ID = 402
export const LOCK_ID = 403
export const PLUG_ID = 404

const text = (value: string): TileText => ({ key: `spec.${value}`, params: {}, text: value })
const POWER = { id: 'switch', kind: 'toggle' as const, label: text('Accendi e spegni'), slots: ['primary' as const] }
const LEVEL = { id: 'level', kind: 'stepper' as const, label: text('Luminosità'), slots: ['secondary' as const] }

const device = (id: number, name: string, type: string): AccessoryPanelDevice => ({
  id, name, type, online: true, features: [], location: null, role: null, displayIcon: null,
})
export const SAMPLE_DEVICES: readonly AccessoryPanelDevice[] = [
  device(LIGHT_ID, 'Luce vialetto', 'light'),
  device(BLIND_ID, 'Tapparella soggiorno', 'cover'),
  device(LOCK_ID, 'Porta ingresso', 'lock'),
  device(PLUG_ID, 'Presa cucina', 'switch'),
]

const OPTIONS: Readonly<Record<number, TileChoiceOptions>> = {
  [LIGHT_ID]: {
    deviceId: LIGHT_ID,
    stored: null,
    stale: [],
    values: [{ key: 'level', label: text('Luminosità'), display: text('60%') }],
    controls: [POWER, LEVEL],
    automatic: { value: null, primaryControl: POWER, secondaryControls: ['level'] },
  },
  [PLUG_ID]: {
    deviceId: PLUG_ID,
    stored: null,
    stale: [],
    values: [
      { key: 'power', label: text('Potenza'), display: text('8 W') },
      { key: 'energy', label: text('Energia oggi'), display: text('0,12 kWh') },
      { key: 'signal', label: text('Segnale'), display: text('Buono') },
    ],
    controls: [POWER],
    automatic: { value: null, primaryControl: POWER, secondaryControls: [] },
  },
}

const off = { ...tileAction('Spegni'), id: 'turnOff' as const }
const TILES: Readonly<Record<number, DeviceTile>> = {
  [LIGHT_ID]: tileOf(LIGHT_ID, 'Luce vialetto', { icon: 'lightbulb', tone: 'primary', stateText: 'Accesa · 60%', secondary: [{ type: 'level', value: 60, step: 10 }], primary: off }),
  [BLIND_ID]: { ...tileOf(BLIND_ID, 'Tapparella soggiorno', { icon: 'blinds', tone: 'primary', stateText: 'Aperta · 70%', primary: null }), kind: 'cover', state: 'open', lit: true },
  [LOCK_ID]: { ...tileOf(LOCK_ID, 'Porta ingresso', { icon: 'lock', tone: 'success', stateText: 'Chiusa a chiave', primary: { ...tileAction('Apri'), id: 'unlock' } }), kind: 'lock', state: 'locked', lit: true },
  [PLUG_ID]: { ...tileOf(PLUG_ID, 'Presa cucina', { icon: 'plug', tone: 'primary', stateText: 'Accesa', primary: off }), kind: 'switch' },
}

const COVER = [
  { key: 'primary.cover.open', icon: 'arrow-up', label: 'Apri' },
  { key: 'primary.cover.stop', icon: 'square', label: 'Ferma' },
  { key: 'primary.cover.close', icon: 'arrow-down', label: 'Chiudi' },
]

function designFor(id: number, choice: TileChoice | undefined): DesignFixture {
  const name = TILES[id]?.name ?? ''
  if (id === BLIND_ID) return designOf(id, name, { commands: COVER })
  const bare = choice?.secondaryControls !== undefined && choice.secondaryControls.length === 0
  return designOf(id, name, { primary: true, ...(id === LIGHT_ID && !bare ? { stepper: 'level' } : {}) })
}

interface ReadInput {
  readonly deviceIds: readonly number[]
  readonly choices?: readonly { readonly deviceId: number; readonly choice: TileChoice }[]
}

const chosenIn = (input: ReadInput, id: number): TileChoice | undefined => input.choices?.find((c) => c.deviceId === id)?.choice

export function ownChoiceClient(): Record<string, unknown> {
  return {
    deviceTiles: {
      getTiles: {
        query: (input: ReadInput) =>
          Promise.resolve({
            unchanged: false,
            revision: 'r',
            tiles: input.deviceIds.map((id) => {
              const tile = TILES[id]
              if (tile === undefined) return null
              const value = OPTIONS[id]?.values.find((v) => v.key === chosenIn(input, id)?.primaryValue)?.display ?? null
              return { ...tile, value }
            }),
          }),
      },
      getDeviceDesigns: {
        query: (input: ReadInput) =>
          Promise.resolve({
            designs: input.deviceIds.map((id) => ({ unchanged: false, deviceId: id, designVersion: 'v', ...designFor(id, chosenIn(input, id)) })),
            unavailable: [],
            failed: [],
          }),
      },
      getOwnTileChoiceOptions: { query: (input: { readonly deviceId: number }) => Promise.resolve(OPTIONS[input.deviceId] ?? null) },
    },
  }
}
