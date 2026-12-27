/**
 * page-compose — the hub's page parts put into the rows of the model (planning#1422), so that the page's one sender, its
 * held values and its failures serve them like any other control. It runs once, before the page reads the model.
 */
import type { HeroAction, HeroCall, HeroControl, HeroModel, HeroRow, HeroText } from '@dominevo/types'

import { inCycle, statedAppliance, type ApplianceProgram } from './appliance-part.js'
import { statedClimate } from './climate-part.js'
import { statedMedia, type MediaPart, type MediaSeek } from './media-part.js'
import { ALARM_ROW, APPLIANCE_ROWS, MEDIA_ROWS, partKind } from './native-page.js'
import { statedControl, statedLight, statedLock, statedSavedPresets, type Reading } from './page-parts.js'
import { DEFAULT_UNITS, type UnitPreference } from '../account/use-unit-preference.js'

/** A word of the app's catalogue. */
export type Word = (key: string) => string

export const WHITE_ID = 'color.white'
const LATCH_ID = 'lock.open'
export const LOCK_ID = 'lock.lock'
const UNLOCK_ID = 'lock.unlock'
export const SAVED_PRESET_PREFIX = 'fan-saved.'
const OSCILLATION_ID = 'fan.oscillating'
/** The one value of a device that is a setting. */
export const SETTING_ID = 'control.value'

function lightRows(model: HeroModel, text: (key: string) => HeroText): readonly HeroRow[] {
  const white = statedLight(model)?.white ?? null
  const rows = model.rows
    // The three whites and six hues of the row are part of what the page draws in full.
    .filter((row) => row.id !== 'color')
    // Zero is the power button's.
    .map((row): HeroRow => (row.id === 'brightness' ? { ...row, controls: row.controls.map((c) => (c.kind === 'slider' ? { ...c, min: Math.max(1, c.min) } : c)) } : row))
  if (white === null || model.gated.includes('page.light')) return rows
  const { kelvin, min, max, step, call, valueArg } = white
  const control: HeroControl = { kind: 'slider', id: WHITE_ID, label: text('v2.devicePage.light.white'), value: kelvin, min, max, step, unit: 'K', call, valueArg }
  return [...rows, { id: 'color', icon: 'sun', status: null, controls: [control] }]
}

const actionId = (control: HeroControl): string | null => (control.kind === 'action' ? control.action.id : null)

/** Only a jammed bolt alerts and takes both commands. */
const isJammed = (model: HeroModel, controls: readonly HeroControl[]): boolean => model.state === 'alert' && [LOCK_ID, UNLOCK_ID].every((id) => controls.some((c) => actionId(c) === id))

/** It is tried again, in those words, before it is opened. */
function jammed(controls: readonly HeroControl[], retry: HeroText): readonly HeroControl[] {
  const again = controls.flatMap((c): readonly HeroControl[] => (c.kind === 'action' && c.action.id === LOCK_ID ? [{ ...c, action: { ...c.action, label: retry } }] : []))
  return [...again, ...controls.filter((c) => actionId(c) !== LOCK_ID)]
}

function lockRows(model: HeroModel, text: (key: string) => HeroText): readonly HeroRow[] {
  const latch = model.gated.includes('page.lock') ? null : (statedLock(model)?.latch ?? null)
  const retry = text('v2.devicePage.lock.retry')
  const lock: HeroControl = { kind: 'action', action: { id: LOCK_ID, label: text('v2.devicePage.lock.lock'), icon: 'lock', call: { cap: 'lock-control', method: 'lock', args: {} }, emphasis: 'primary', confirm: null } }
  return model.rows.map((row) => {
    if (row.id !== 'lock') return row
    // The row has the latch only in some states; the part has it in all it may be used in.
    const others = row.controls.filter((c) => actionId(c) !== LATCH_ID)
    // Unlocked beside an open door: the hub names no command for the bolt, and the page draws the one that waits.
    const waiting = model.state === 'standby' && !others.some((c) => actionId(c) === LOCK_ID) ? [lock] : []
    return { ...row, controls: [...waiting, ...(isJammed(model, others) ? jammed(others, retry) : others), ...(latch === null ? [] : [{ kind: 'action' as const, action: latch }])] }
  })
}

/** Binary fractions make 70.628000000000001 of a conversion. */
const clean = (value: number): number => Number(value.toFixed(6))
const shownIn = ({ scale, offset }: Reading, value: number): number => clean(value * scale + offset)

/** The number of a setting as this person reads it; `null` = the device has no such number, or the hub has not said how it reads. */
export function settingReading(model: HeroModel, units: UnitPreference): Reading | null {
  const reads = partKind(model) === 'control' ? (statedControl(model)?.reads ?? null) : null
  if (reads === null) return null
  const imperial = reads.by === 'temperature' ? units.temperature === 'fahrenheit' : units.system === 'imperial'
  return imperial ? reads.imperial : reads.metric
}

/** What the device is sent for a value chosen in the unit it is shown in. */
export function asReported(reading: Reading | null, id: string, value: string | number): string | number {
  return reading === null || id !== SETTING_ID || typeof value !== 'number' ? value : clean((value - reading.offset) / reading.scale)
}

function controlRows(model: HeroModel, reading: Reading | null): readonly HeroRow[] {
  if (reading === null) return model.rows
  const shown = (value: number): number => shownIn(reading, value)
  const read = (c: HeroControl): HeroControl => {
    if (c.kind !== 'slider' && c.kind !== 'number') return c
    const common = { value: c.value === null ? null : shown(c.value), unit: reading.unit ?? c.unit }
    if (c.kind === 'slider') return { ...c, ...common, min: shown(c.min), max: shown(c.max), step: clean(c.step * reading.scale) }
    return { ...c, ...common, step: c.step === null ? null : clean(c.step * reading.scale) }
  }
  return model.rows.map((row) => ({ ...row, controls: row.controls.map(read) }))
}

function fanRows(model: HeroModel, text: (key: string) => HeroText): readonly HeroRow[] {
  const directions = { forward: text('v2.devicePage.fan.forward'), reverse: text('v2.devicePage.fan.reverse') }
  // A fan with axes has one switch for each of them: the single one would say the same a second time.
  const byAxis = (model.oscillation ?? []).length > 0
  const rows = model.rows.map((row) => ({
    ...row,
    controls: row.controls
      .filter((c) => !(byAxis && c.kind === 'toggle' && c.id === OSCILLATION_ID))
      .map((c) => (c.kind === 'picker' && c.id === 'fan.direction' ? { ...c, optionLabels: directions } : c)),
  }))
  const saved = model.gated.includes('page.fan') ? [] : (statedSavedPresets(model) ?? [])
  if (saved.length === 0) return rows
  const controls = saved.map(({ id, name, call }): HeroControl => ({ kind: 'action', action: { id: `${SAVED_PRESET_PREFIX}${id}`, label: { en: name, it: name }, icon: 'fan', call, emphasis: 'normal', confirm: null } }))
  return [...rows, { id: 'fan', icon: 'fan', status: null, controls }]
}

export const MODE_ID = 'climate.mode'
export const TARGET_ID = 'climate.target'
const OFF_MODE = 'off'

function climateModel(model: HeroModel, text: (key: string) => HeroText): HeroModel {
  const part = statedClimate(model)
  if (part === undefined) return model
  const rows = model.rows
    // The hub's row has the target only when the device declares its range; the part always has it.
    .filter((row) => row.id !== 'setpoint')
    .map((row) => ({
      ...row,
      // Off is the power button's.
      controls: row.controls.map((c) => (c.kind === 'picker' && c.id === MODE_ID ? { ...c, options: c.options.filter((o) => o !== OFF_MODE), current: c.current === OFF_MODE ? null : c.current } : c)),
    }))
  const { target } = part
  const setpoint: readonly HeroRow[] =
    target === null || model.gated.includes('page.climate')
      ? []
      : [{ id: 'setpoint', icon: 'thermometer', status: null, controls: [{ kind: 'slider', id: TARGET_ID, label: text('v2.devicePage.climate.target'), unit: '°', ...target }] }]
  const ownPower = model.ownPower ?? (part.unread === null ? null : { source: 'climate-control' as const, on: null, assumed: false, ...part.unread })
  // A gate names the power only when the hub's model had one.
  const gated = model.ownPower === null && model.gated.includes('page.climate') ? [...model.gated, 'own-power'] : model.gated
  return { ...model, ownPower, gated, rows: [...rows, ...setpoint] }
}

const START_IDS: ReadonlySet<string> = new Set(['cycle.start', 'cycle.resume'])
/** Whether the command begins or goes on with a cycle: what a machine may refuse. */
export const startsCycle = (id: string): boolean => START_IDS.has(id)

function applianceModel(model: HeroModel, text: (key: string) => HeroText): HeroModel {
  const part = statedAppliance(model)
  if (part === undefined) return model
  const rows = model.rows.filter((row) => !APPLIANCE_ROWS.has(row.id))
  // The plug that feeds it cuts the cycle as its own power does, and asks in the same words.
  const ownPower = model.ownPower !== null && inCycle(part) ? { ...model.ownPower, turnOff: { ...model.ownPower.turnOff, confirm: 'off-while-running' as const } } : model.ownPower
  if (model.gated.includes('page.appliance')) return { ...model, rows }
  const { program, power, commands } = part
  const row = (id: HeroRow['id'], controls: readonly HeroControl[]): readonly HeroRow[] => (controls.length === 0 ? [] : [{ id, icon: 'activity', status: null, controls: [...controls] }])
  const picker = (call: HeroCall, { options, selected, valueArg }: ApplianceProgram): HeroControl => ({
    kind: 'picker',
    id: 'appliance.program',
    label: text('v2.devicePage.appliance.program'),
    options: options.map((o) => o.id),
    optionLabels: Object.fromEntries(options.map((o) => [o.id, { en: o.label, it: o.label }])),
    current: selected,
    call,
    valueArg,
  })
  const added = [
    ...row('cycle', commands.map((action) => ({ kind: 'action', action }))),
    ...row('program', program === null || program.call === null ? [] : [picker(program.call, program)]),
    ...row('appliance-power', power === null ? [] : [{ kind: 'toggle', id: 'appliance.power', label: text('v2.devicePage.appliance.power'), ...power }]),
  ]
  return { ...model, ownPower, rows: [...added, ...rows] }
}

export const SEEK_ID = 'track.position'
const SECOND_MS = 1000
/** The two that change the track have a line of their own, under play and stop. */
const SKIPS: ReadonlySet<string> = new Set(['playback.previous', 'playback.next'])

type SliderControl = Extract<HeroControl, { readonly kind: 'slider' }>

export const seekControl = (seek: MediaSeek, label: HeroText): SliderControl => ({ kind: 'slider', id: SEEK_ID, label, value: seek.position, min: 0, max: seek.duration, step: SECOND_MS, unit: '', call: seek.call, valueArg: seek.valueArg })

function mediaControls({ seek, volume, source }: MediaPart, text: (key: string) => HeroText): Readonly<Record<'now-playing' | 'volume' | 'source', readonly HeroControl[]>> {
  const mute = volume?.mute ?? null
  const press = (action: HeroAction | null): readonly HeroControl[] => (action === null ? [] : [{ kind: 'action', action }])
  return {
    'now-playing': seek === null ? [] : [seekControl(seek, text('v2.devicePage.media.position'))],
    volume: [
      ...(volume === null || volume.set === null ? [] : [{ kind: 'slider' as const, id: 'volume.level', label: text('v2.devicePage.media.volume'), value: volume.level, unit: '%', ...volume.set }]),
      ...press(volume?.down ?? null),
      ...press(volume?.up ?? null),
      // A player that never says whether it is muted gets a key, not a switch that would claim it.
      ...(mute === null ? [] : mute.reads ? [{ kind: 'toggle' as const, id: 'volume.mute', label: text('v2.devicePage.media.mute'), on: mute.on, turnOn: mute.turnOn, turnOff: mute.turnOff }] : press(mute.turnOn)),
    ],
    source: source === null || source.call === null ? [] : [{ kind: 'picker', id: 'source.pick', label: text('v2.devicePage.media.source'), current: source.current, options: [...source.options], call: source.call, valueArg: source.valueArg }],
  }
}

/** Shuffle and repeat. The hub's own row has them only while the player is on. */
function mediaModes({ shuffle, repeat }: MediaPart, text: (key: string) => HeroText): readonly HeroControl[] {
  const optionLabels = { off: text('v2.devicePage.off'), all: text('v2.devicePage.media.repeatAll'), one: text('v2.devicePage.media.repeatOne') }
  return [
    ...(shuffle === null ? [] : [{ kind: 'toggle' as const, id: 'playback.shuffle', label: text('v2.devicePage.media.shuffle'), ...shuffle }]),
    ...(repeat === null ? [] : [{ kind: 'picker' as const, id: 'playback.repeat', label: text('v2.devicePage.media.repeat'), ...repeat, options: [...repeat.options], optionLabels }]),
  ]
}

function mediaModel(model: HeroModel, text: (key: string) => HeroText): HeroModel {
  const part = statedMedia(model)
  if (part === undefined) return model
  const { phase, transport, track, source } = part
  const gated = model.gated.includes('page.media')
  const keys = (offered: (id: string) => boolean): readonly HeroControl[] => transport.filter((action) => offered(action.id)).map((action) => ({ kind: 'action', action }))
  const kept = model.rows.filter((row) => !MEDIA_ROWS.has(row.id) && row.id !== 'playback')
  const row = (id: HeroRow['id'], icon: HeroRow['icon'], controls: readonly HeroControl[]): readonly HeroRow[] => (controls.length === 0 ? [] : [{ id, icon, status: null, controls: [...controls] }])
  const own = mediaControls(part, text)
  const added = gated ? [] : [...row('now-playing', 'music', [...own['now-playing'], ...keys((id) => !SKIPS.has(id))]), ...row('playback', 'play', keys((id) => SKIPS.has(id))), ...row('volume', 'volume-2', own.volume), ...row('source', 'radio', own.source)]
  // The tiles of the track and the source, which the hub sends without a name.
  const said = new Set([track, source?.current ?? null])
  const left = model.sideTiles.left.filter((tile) => !said.has(tile.value.en))
  // Until its first reading a player is not known to be off.
  const ownPower = model.ownPower !== null && phase === 'unknown' ? { ...model.ownPower, on: null } : model.ownPower
  const modes = row('playback', 'play', mediaModes(part, text))
  return { ...model, ownPower, gated: gated ? [...model.gated, 'playback'] : model.gated, rows: [...added, ...modes, ...kept], sideTiles: { ...model.sideTiles, left } }
}

export function withPageParts(model: HeroModel, word: Word, units: UnitPreference = DEFAULT_UNITS): HeroModel {
  const text = (key: string): HeroText => ({ en: word(key), it: word(key) })
  switch (partKind(model)) {
    case 'light':
      return { ...model, rows: [...lightRows(model, text)] }
    case 'lock':
      return { ...model, rows: [...lockRows(model, text)] }
    case 'control':
      return { ...model, rows: [...controlRows(model, settingReading(model, units))] }
    case 'fan':
      return { ...model, rows: [...fanRows(model, text)] }
    case 'climate':
      return climateModel(model, text)
    case 'appliance':
      return applianceModel(model, text)
    case 'media':
      return mediaModel(model, text)
    case 'alarm':
      return { ...model, rows: model.rows.filter((row) => row.id !== ALARM_ROW) }
    default:
      return model
  }
}
