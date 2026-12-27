/** What a control shows between the command that was sent and the device's own report. */
import type { HeroControl, HeroModel } from '@dominevo/types'

import { BAND_ID, statedClimate, type BandEnds } from './climate-part.js'
import { get } from './page-parts.js'

type ControlValue = string | number | boolean | BandEnds | null

export interface SentValue {
  readonly id: string
  readonly value: string | number | boolean | BandEnds
  /** What the device reported when it was sent: any other report ends the wait. */
  readonly over: ControlValue
}

const OWN_POWER = 'own-power'

const controlsOf = (model: HeroModel): readonly HeroControl[] => model.rows.flatMap((row) => row.controls)

function valueOf(control: HeroControl): ControlValue {
  switch (control.kind) {
    case 'action':
      return null
    case 'toggle':
      return control.on
    case 'picker':
      return control.current
    case 'slider':
    case 'number':
    case 'text':
      return control.value
  }
}

export function reportedValue(model: HeroModel, id: string): ControlValue {
  if (id === OWN_POWER) return model.ownPower?.on ?? null
  if (id === BAND_ID) return statedClimate(model)?.band ?? null
  const control = controlsOf(model).find((c) => c.kind !== 'action' && c.id === id)
  return control === undefined ? null : valueOf(control)
}

/** The switch an action turns on or off; `null` for an action that sets no value. */
export function switchedBy(model: HeroModel, actionId: string): Pick<SentValue, 'id' | 'value'> | null {
  const toggles = [...(model.ownPower === null ? [] : [{ ...model.ownPower, id: OWN_POWER }]), ...controlsOf(model).flatMap((c) => (c.kind === 'toggle' ? [c] : []))]
  const toggle = toggles.find((c) => c.turnOn.id === actionId || c.turnOff.id === actionId)
  return toggle === undefined ? null : { id: toggle.id, value: toggle.turnOn.id === actionId }
}

const isBandEnds = (value: ControlValue | undefined): value is BandEnds => typeof value === 'object' && value !== null
const isSame = (a: ControlValue, b: ControlValue): boolean => (isBandEnds(a) && isBandEnds(b) ? a.low === b.low && a.high === b.high : a === b)

export function isAwaited(model: HeroModel, { id, value, over }: SentValue): boolean {
  const reported = reportedValue(model, id)
  return isSame(reported, over) && !isSame(reported, value)
}

function put(control: HeroControl, value: SentValue['value']): HeroControl {
  if (control.kind === 'toggle' && typeof value === 'boolean') return { ...control, on: value }
  if (control.kind === 'picker' && typeof value === 'string') return { ...control, current: value }
  if (control.kind === 'text' && typeof value === 'string') return { ...control, value }
  if ((control.kind === 'slider' || control.kind === 'number') && typeof value === 'number') return { ...control, value }
  return control
}

/** The two setpoints are no control of a row: they are read off the page part. */
function withBand(model: HeroModel, ends: BandEnds): HeroModel {
  const part = statedClimate(model)
  if (part === undefined || part.band === null) return model
  const page = get(model, 'page')
  const climate = { ...part, band: { ...part.band, low: ends.low, high: ends.high } }
  return Object.assign({}, model, { page: Object.assign({}, page, { climate }) })
}

/** The model with each awaited value in place of the reported one. */
export function withSentValues(model: HeroModel, sent: readonly SentValue[]): HeroModel {
  const awaited = new Map(sent.filter((s) => isAwaited(model, s)).map((s) => [s.id, s.value]))
  if (awaited.size === 0) return model
  const power = awaited.get(OWN_POWER)
  const band = awaited.get(BAND_ID)
  const base = isBandEnds(band) ? withBand(model, band) : model
  return {
    ...base,
    ownPower: model.ownPower !== null && typeof power === 'boolean' ? { ...model.ownPower, on: power } : model.ownPower,
    rows: model.rows.map((row) => ({
      ...row,
      controls: row.controls.map((control) => {
        const value = control.kind === 'action' ? undefined : awaited.get(control.id)
        return value === undefined ? control : put(control, value)
      }),
    })),
  }
}
