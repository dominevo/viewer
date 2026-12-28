/**
 * page-model — what the device page draws, as pure data read off the hub's hero model (planning#1422).
 *
 * The page has fixed places (headline, buttons, adjustments, values, the rows that open another page) and this module
 * puts every part of the model in one of them, once: a value the headline or the consumption already says is not said
 * again. A part the hub lists in `gated` keeps its value and loses its controls. Unknown stays unknown all the way
 * (`null`), never off and never zero.
 */
import type { HeroAction, HeroControl, HeroMeasurement, HeroModel, HeroOscillationAxis, HeroRow, HeroText } from '@dominevo/types'
import { isNotReported } from '@dominevo/types/client'
import { deviceTone, modelLit, type DeviceTone } from '../hero/device-tone.js'
import { heroText, type HeroLocale } from '../hero/hero-view.js'
import { levelText, optionLabel, withUnit } from './adjust-model.js'
import { statedAppliance, type AppliancePart } from './appliance-part.js'
import { BAND_ID, statedClimate, type ClimatePart } from './climate-part.js'
import { statedAlarm, type AlarmPart } from './alarm-part.js'
import { statedMedia, type MediaPart } from './media-part.js'
import { commandRule } from './command-safety.js'
import { MOTION_ROW, partKind, ROW_LABEL_KEYS, type PartKind } from './native-page.js'
import { LOCK_ID, MODE_ID, TARGET_ID, SAVED_PRESET_PREFIX, SEEK_ID, seekControl, SETTING_ID, startsCycle, WHITE_ID } from './page-compose.js'
import { statedControl, statedLight, statedLock, statedPowerCycle, statedSince, statedSiren, type Rgb, type SirenAmount } from './page-parts.js'
import { isStatusKind } from './kind-status.js'
import { statedFaults, statedId, statedOfflineSince, statedVolts } from './stated-fields.js'

export type HeroPill = NonNullable<HeroRow['pills']>[number]

/** A text of the page: the hub's own words, or a key of the app's catalogue. */
export type PageLabel = { readonly text: string } | { readonly key: string }

export interface PowerButton {
  readonly id: string
  /** `null` = not known: both commands are offered, neither as the current one. */
  readonly on: boolean | null
  /** Filled with the device's colour: the page has one such button at most, the one that serves its state. */
  readonly solid: boolean
  readonly turnOn: HeroAction
  readonly turnOff: HeroAction
  /** Turning on asks which of these to start. Empty = it need not. */
  readonly starts: readonly HeroAction[]
}

export type AdjustControl = Exclude<HeroControl, { readonly kind: 'action' }>

export interface AdjustBlock {
  readonly key: string
  /** Drawn above the block when it differs from the one before ("System"). */
  readonly group: string | null
  /** The row's own name and value: only for a kind that repeats (a circuit), where the control's label is not enough. */
  readonly heading: { readonly label: PageLabel; readonly value: string | null } | null
  readonly pills: readonly HeroPill[]
  readonly controls: readonly AdjustControl[]
}

export interface ValueRow {
  readonly key: string
  readonly label: PageLabel
  /** `null` = not reported. */
  readonly value: string | null
  /** A clock time, printed in the person's own time zone instead of `value`. */
  readonly at: number | null
}

export interface ColorSwatch {
  readonly rgb: Rgb
  readonly selected: boolean
  readonly action: HeroAction
}

export interface SirenView {
  /** The ids of `actions`, in the order they are drawn. */
  readonly offered: readonly string[]
  readonly actions: readonly HeroAction[]
  readonly sounding: boolean
  readonly endsAt: number | null
  readonly estimated: boolean
  readonly amounts: readonly SirenAmount[]
}

export type TargetControl = Extract<HeroControl, { readonly kind: 'slider' }>

/** The dial of a climate device; the target is its live control, with the value just sent. */
export interface ClimateView {
  readonly part: ClimatePart
  readonly target: TargetControl | null
  /** The band may be set by this person, on this device. */
  readonly bandSettable: boolean
}

/** Where the track is; the control has the value just sent, and then the clock waits for the player. */
export interface SeekView {
  readonly control: TargetControl
  /** `false` = this person may only look. */
  readonly movable: boolean
  readonly playingSince: number | null
}

/** One failure is shown for the whole group, and the group is held as one. */
export const SWATCH_ID = 'color.swatch'
export const AXIS_ID = 'fan.axis'

export interface PageView {
  readonly headline: string
  readonly headlineSince: { readonly at: number; readonly kind: 'updated' | 'changed' } | null
  readonly subline: string
  /** The device's faults, or why an automation or a script failed, in the hub's words; `null` = nothing is wrong, or no reason is known. */
  readonly problem: string | null
  readonly icon: string
  readonly tone: DeviceTone
  readonly lit: boolean
  /** Its colour says that something is wrong: on the icon and the words, never on a button. */
  readonly faulty: boolean
  readonly offline: boolean
  readonly artworkUrl: string | null
  readonly power: PowerButton | null
  readonly timer: boolean
  /** When a run that is going ends, for a person who may not touch it; `null` = none, or it is in the timer's own place. */
  readonly timerUntil: number | null
  readonly actions: readonly { readonly key: string; readonly actions: readonly HeroAction[] }[]
  readonly adjustments: readonly AdjustBlock[]
  /** The controls that are drawn and take no press now: a colour of a lamp that is off, the bolt of an open door. */
  readonly held: ReadonlySet<string>
  /** Why the main command waits, or a control is drawn blocked. */
  readonly note: PageLabel | null
  /** 0..100 of the cycle of an appliance. */
  readonly progress: number | null
  readonly swatches: readonly ColorSwatch[]
  readonly axes: readonly HeroOscillationAxis[]
  readonly siren: SirenView | null
  readonly climate: ClimateView | null
  readonly seek: SeekView | null
  /** `null` also for a person who may not command it. */
  readonly alarm: AlarmPart | null
  readonly values: readonly ValueRow[]
}

const MEASURE_LABEL_KEYS: Readonly<Record<string, string>> = {
  temperature: 'v2.devicePage.measure.temperature',
  humidity: 'v2.devicePage.measure.humidity',
  power: 'v2.devicePage.measure.power',
  contact: 'v2.devicePage.measure.contact',
  motion: 'v2.devicePage.measure.motion',
  illuminance: 'v2.devicePage.measure.illuminance',
  co2: 'v2.devicePage.measure.co2',
  voc: 'v2.devicePage.measure.voc',
  pm25: 'v2.devicePage.measure.pm25',
  pm10: 'v2.devicePage.measure.pm10',
  aqi: 'v2.devicePage.measure.aqi',
  text: 'v2.devicePage.measure.text',
}

/** The tiles that say what the page of a kind says in its own place: the headline and its age, or a switch. */
const KIND_SAYS: Readonly<Partial<Record<PartKind, readonly string[]>>> = {
  lock: ['lock.state', 'since'],
  fan: ['fan.oscillation'],
  alarm: ['mode', 'since'],
}
/** The facts of the hub's status line that such a page says in full further down, or beside the headline. */
const KIND_SAYS_FACTS: Readonly<Partial<Record<PartKind, readonly string[]>>> = {
  light: ['level', 'reading'],
  fan: ['speed', 'temperature', 'humidity'],
  control: ['since'],
  alarm: ['since'],
  media: ['source', 'volume', 'progress'],
}
/** A lamp and a fan are on or off by their switch, whatever else they report: a fan that is off still has a speed. */
const SWITCHED: ReadonlySet<PartKind | null> = new Set<PartKind | null>(['light', 'fan'])

/** `undefined` = the switch does not lead here; `null` = it does, and is not known. */
function leadingSwitch(model: HeroModel): boolean | null | undefined {
  return SWITCHED.has(partKind(model)) && model.ownPower !== null && model.state !== 'offline' && model.state !== 'alert' ? model.ownPower.on : undefined
}

/** Rows that repeat under one kind: each says its own name and value. */
const NAMED_ROWS: ReadonlySet<string> = new Set(['circuit', 'system-mode', 'heat-pump-power'])
/** The timer has its own button; its row is not drawn a second time. */
const TIMER_ROW = 'run-for'

/** Not reported: never a zero, never an empty place. */
const UNKNOWN = '—'

function reported(text: HeroText, locale: HeroLocale): string | null {
  return isNotReported(text) ? null : heroText(text, locale)
}

function measured(m: HeroMeasurement, locale: HeroLocale): string | null {
  const value = reported(m.value, locale)
  return value === null ? null : withUnit(value, m.unit)
}

/** The row toggle that is the device's own power (a humidifier, an automation), when it has no power slot. */
function powerToggle(rows: readonly HeroRow[]): Extract<HeroControl, { kind: 'toggle' }> | null {
  for (const row of rows) {
    for (const control of row.controls) {
      if (control.kind === 'toggle' && (control.id === 'automation.enabled' || control.id.endsWith('.power'))) return control
    }
  }
  return null
}

type PowerCommands = Omit<PowerButton, 'solid'>

function powerOf(model: HeroModel, rows: readonly HeroRow[]): PowerCommands | null {
  if (model.ownPower !== null) {
    if (model.gated.includes('own-power')) return null
    const { on, turnOn, turnOff } = model.ownPower
    return { id: 'own-power', on, turnOn, turnOff, starts: on === false ? (climatePartOf(model)?.startModes ?? []) : [] }
  }
  const toggle = powerToggle(rows)
  return toggle === null ? null : { id: toggle.id, on: toggle.on, turnOn: toggle.turnOn, turnOff: toggle.turnOff, starts: [] }
}

function climatePartOf(model: HeroModel): ClimatePart | undefined {
  return partKind(model) === 'climate' ? statedClimate(model) : undefined
}

function appliancePartOf(model: HeroModel): AppliancePart | undefined {
  return partKind(model) === 'appliance' ? statedAppliance(model) : undefined
}

function mediaPartOf(model: HeroModel): MediaPart | undefined {
  return partKind(model) === 'media' ? statedMedia(model) : undefined
}

/** The kinds whose page may have a main button beside the power. */
const ONE_SOLID: ReadonlySet<PartKind | null> = new Set<PartKind | null>(['climate', 'appliance', 'media'])

function isFaulty(model: HeroModel): boolean {
  return ONE_SOLID.has(partKind(model)) && (model.state === 'alert' || statedFaults(model).length > 0 || appliancePartOf(model)?.phase === 'error')
}

/** Turning off is the main button only where nothing else is, and only while the device is at work. */
function isPowerSolid(model: HeroModel, { on }: PowerCommands, lit: boolean, faulty: boolean): boolean {
  if (on !== true || !ONE_SOLID.has(partKind(model))) return on === true
  const others = appliancePartOf(model)?.commands ?? mediaPartOf(model)?.transport ?? []
  return lit && !faulty && others.length === 0
}

function rowLabel(row: HeroRow, locale: HeroLocale): PageLabel {
  return row.label === undefined ? { key: ROW_LABEL_KEYS[row.id] ?? 'v2.devicePage.row.mode' } : { text: heroText(row.label, locale) }
}

/** `elsewhere` = the control the page draws in its own place: the target on the dial. */
function adjustmentsOf(rows: readonly HeroRow[], power: PowerCommands | null, locale: HeroLocale, elsewhere: string | null): readonly AdjustBlock[] {
  return rows.flatMap((row, index): readonly AdjustBlock[] => {
    if (row.id === TIMER_ROW) return []
    const controls = row.controls.filter((c): c is AdjustControl => c.kind !== 'action' && c.id !== power?.id && c.id !== elsewhere)
    const named = NAMED_ROWS.has(row.id)
    const pills = row.pills ?? []
    if (controls.length === 0 && pills.length === 0 && !named) return []
    // A row that only repeats its one control's name says nothing of its own.
    const only = controls.length === 1 && row.status === null && row.label !== undefined && controls[0]?.label.en === row.label.en
    const heading = named && !only ? { label: rowLabel(row, locale), value: row.status === null ? null : (reported(row.status, locale) ?? '—') } : null
    return [{ key: `${row.id}-${index}`, group: row.group === undefined ? null : heroText(row.group, locale), heading, pills, controls }]
  })
}

function headlineMeasurement(model: HeroModel): HeroMeasurement | null {
  if (model.measurement !== undefined) return model.measurement
  return model.type === 'sensor' ? (model.measurements?.[0] ?? null) : null
}

function sublineOf(model: HeroModel, headline: string, lead: HeroMeasurement | null, locale: HeroLocale, word: PageWords): string {
  if (lead !== null) return reported(lead.word, locale) ?? ''
  const kind = partKind(model)
  const climate = climatePartOf(model)
  // The dial says its numbers; beside the mode there is only what it does. A valve alone says it in the hub's words.
  if (climate !== undefined && model.ownPower !== null) {
    if (model.state === 'offline') return ''
    const { doing, targetHumidity } = climate
    return [...(doing === null ? [] : [heroText(doing, locale)]), ...(targetHumidity === null ? [] : [`${word('v2.devicePage.climate.targetHumidity')} ${Math.round(targetHumidity)}%`])].join(PART)
  }
  const media = mediaPartOf(model)
  const playing = [media?.track ?? null, media?.artist ?? null].filter((part) => part !== null).join(' — ')
  const drawnElsewhere = new Set<string>([...((kind === null ? undefined : KIND_SAYS_FACTS[kind]) ?? []), ...(model.badges.some((b) => b.id === 'battery') ? ['battery'] : []), 'link', 'air-quality', ...(climate?.valve ? ['valve'] : []), ...(model.consumption === null ? [] : ['power', 'energy'])])
  const caption = model.caption === undefined ? [] : [heroText(model.caption, locale)]
  const startsIn = appliancePartOf(model)?.startsIn ?? null
  const facts = model.facts.filter((f) => !drawnElsewhere.has(f.id) && !isNotReported(f.text)).map((f) => heroText(f.text, locale))
  return [...new Set([playing, ...caption, ...(startsIn === null ? [] : [heroText(startsIn, locale)]), ...facts])].filter((text) => text !== '' && text !== headline).join(' · ')
}

/** What sets the parts of a status line apart, as the hub joins them. */
const PART = ' · '
const RUNNABLE_ROWS: ReadonlySet<string> = new Set(['automation', 'script'])

/** The faults the hub states, once each and without what the page already says. */
function faultsOf(model: HeroModel, said: readonly string[], locale: HeroLocale): string | null {
  const labels = [...new Set(statedFaults(model).map((label) => heroText(label, locale)))].filter((label) => label !== '' && !said.includes(label))
  return labels.length === 0 ? null : labels.join(PART)
}

/** The hub says the reason only at the end of the row's status: "Failed · Ran 2 h ago · <reason>". */
function runProblemOf(model: HeroModel, locale: HeroLocale): string | null {
  const status = model.rows.find((row) => RUNNABLE_ROWS.has(row.id))?.status ?? null
  if (status === null) return null
  const [, ...rest] = heroText(status, locale).split(PART)
  const last = model.facts.find((fact) => fact.id === 'last-run')
  const reason = last !== undefined && rest[0]?.includes(heroText(last.text, locale)) === true ? rest.slice(1) : rest
  return reason.length === 0 ? null : reason.join(PART)
}

function valuesOf(model: HeroModel, rows: readonly HeroRow[], lead: HeroMeasurement | null, said: readonly string[], locale: HeroLocale): readonly ValueRow[] {
  const kind = partKind(model)
  // The names of what is said already: by the headline, the consumption, a control or the kind's own place.
  const climate = climatePartOf(model)
  const appliance = appliancePartOf(model)
  const spent: ReadonlySet<string | null> = new Set([
    // Beside the headline, or in the programme's own place; a cycle that is paused has no end.
    ...(appliance === undefined ? [] : ['remaining', 'since', ...(appliance.program === null ? [] : ['program']), ...(appliance.phase === 'run' ? [] : ['ends'])]),
    // Its own row below says the valve, also when it has not reported.
    ...(kind === 'media' ? ['volume.level'] : []),
    ...(climate === undefined ? [] : [...(climate.current === null ? [] : ['temperature']), ...(climate.humidity === null ? [] : ['humidity']), ...(climate.valve === null ? [] : ['valve'])]),
    ...(lead === null ? [] : [lead.quantity]),
    ...(model.consumption?.detail ?? []).map(statedId),
    ...(model.consumption?.kind === 'power' ? ['power'] : []),
    ...rows.flatMap((row) => row.controls.flatMap((c) => (c.kind === 'action' ? [] : [c.id]))),
    ...((kind === null ? undefined : KIND_SAYS[kind]) ?? []),
    // The battery has its own row below, with its voltage.
    ...(model.badges.some((b) => b.id === 'battery') ? ['battery'] : []),
  ].filter((id) => id !== null))
  const tiles = [...model.sideTiles.left, ...model.sideTiles.right].filter((tile) => !spent.has(statedId(tile)))
  const named = new Set(tiles.map(statedId))
  const measurements = (model.measurements ?? []).filter((m) => !spent.has(m.quantity) && !named.has(m.quantity))
  const measuredIds = new Set<string>(measurements.map((m) => m.quantity))
  // A row that only says something (a contact) and that nothing above has said.
  const spoken = model.rows.filter((row) => row.controls.length === 0 && (row.pills ?? []).length === 0 && !NAMED_ROWS.has(row.id) && !measuredIds.has(row.id) && row.placement !== 'scene' && row.id !== TIMER_ROW && !model.gated.includes(row.id))
  return [
    ...tiles.map((tile, i): ValueRow => ({ key: `tile-${i}`, label: { text: heroText(tile.label, locale) }, value: reported(tile.value, locale), at: tile.at ?? null })),
    ...measurements.map((m): ValueRow => ({ key: `measure-${m.quantity}`, label: { key: MEASURE_LABEL_KEYS[m.quantity] ?? 'v2.devicePage.measure.text' }, value: measured(m, locale), at: null })),
    ...spoken.flatMap((row, i): readonly ValueRow[] => {
      const value = row.status === null ? null : reported(row.status, locale)
      return value === null || said.includes(value) ? [] : [{ key: `row-${i}`, label: rowLabel(row, locale), value, at: null }]
    }),
    ...model.badges.flatMap((badge): readonly ValueRow[] => {
      if (badge.id === 'battery') return [{ key: 'battery', label: { key: 'v2.devicePage.battery' }, value: batteryText(badge.value, statedVolts(badge), locale), at: null }]
      if (badge.id === 'network-link') return [{ key: 'link', label: { key: 'v2.devicePage.link' }, value: linkText(badge.value, reported(badge.label, locale)), at: null }]
      return []
    }),
  ]
}

function batteryText(level: number | null, volts: number | null, locale: HeroLocale): string | null {
  const parts = [...(level === null ? [] : [`${level}%`]), ...(volts === null ? [] : [withUnit(new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(volts), 'V')])]
  return parts.length === 0 ? null : parts.join(PART)
}

function linkText(signal: number | null, label: string | null): string | null {
  const parts = [label, signal === null ? null : `${signal}%`].filter((p): p is string => p !== null)
  return parts.length === 0 ? null : parts.join(' · ')
}

/** The rows with the controls this person gets on this device. */
function offeredRows(model: HeroModel): readonly HeroRow[] {
  const offered = (control: HeroControl): boolean => !('call' in control) || commandRule(model, control.call) !== 'never'
  return model.rows.map((row) => ({ ...row, controls: model.gated.includes(row.id) && !isDrawnBlocked(model, row) ? [] : row.controls.filter(offered) }))
}

/** Whether a switch follows motion is drawn on its web card also to a person who may not change it; a generic device's card hides it. */
const isDrawnBlocked = ({ type }: HeroModel, row: HeroRow): boolean => row.id === MOTION_ROW && type !== 'generic' && !isStatusKind(type)

export const controlIds = (row: HeroRow): readonly string[] => row.controls.map((c) => (c.kind === 'action' ? c.action.id : c.id))

function blockedIds(model: HeroModel): readonly string[] {
  return model.rows.filter((row) => model.gated.includes(row.id) && isDrawnBlocked(model, row)).flatMap(controlIds)
}

/** What the hub titles a device with when its switch leads. */
const SWITCH_TITLES: ReadonlySet<string> = new Set(['On', 'Off', UNKNOWN])

/**
 * Whether the headline is what the switch says, and so has held since the switch changed. Of a lamp and a fan it is. Of any
 * other kind the hub's words must be those of a switch, and come from it: a cover, a humidifier or a plug that shows a
 * temperature may have a switch too, and "On" may be the humidifier's own.
 */
function isSwitchTitled(model: HeroModel): boolean {
  const kind = partKind(model)
  if (kind === 'siren' || kind === 'control') return true
  if (model.state === 'alert' || isStatusKind(model.type)) return false
  if (leadingSwitch(model) !== undefined) return true
  if (!SWITCH_TITLES.has(model.title.en)) return false
  const words = model.provenance.filter(({ partId }) => partId === 'state')
  // Whatever else a plug reads, a title of on or off is its switch's.
  return model.type === 'switch' || (words.length > 0 && words.every(({ cap }) => cap === 'switch'))
}

/** The kinds whose switch has no other place to be read in when the headline is about something else. */
const SAYS_SWITCH: ReadonlySet<PartKind | null> = new Set<PartKind | null>([null, 'plug', 'light', 'fan'])

function switchValue(model: HeroModel, headline: string, word: PageWords): readonly ValueRow[] {
  if (model.ownPower?.source !== 'switch' || model.state === 'offline' || !SAYS_SWITCH.has(partKind(model)) || isSwitchTitled(model)) return []
  const { on } = model.ownPower
  const value = on === null ? null : switchText(on, word)
  // A kind read from its own capability has its own words in the headline's place.
  return value === headline && !isStatusKind(model.type) ? [] : [{ key: 'switch', label: { key: 'v2.devicePage.switch' }, value, at: null }]
}

/** How long the headline has held: offline when the hub knows since when, else the reading it shows, else the power. */
function headlineSinceOf(model: HeroModel, lead: HeroMeasurement | null): PageView['headlineSince'] {
  if (model.state === 'offline') {
    const at = statedOfflineSince(model)
    return at === null ? null : { at, kind: 'changed' }
  }
  if (lead === null) {
    const at = partKind(model) === 'appliance' ? (appliancePartOf(model)?.since ?? null) : partKind(model) === 'media' ? (mediaPartOf(model)?.since ?? null) : partKind(model) === 'alarm' ? (statedAlarm(model)?.since ?? null) : isSwitchTitled(model) ? statedSince(model) : null
    return at === null ? null : { at, kind: 'changed' }
  }
  return lead.since === null ? null : { at: lead.since, kind: lead.sinceKind }
}

/** The hub states a restart for whatever has a switch; the web card of these offers none. */
const NO_RESTART: ReadonlySet<string> = new Set(['generic', 'vehicle'])

/** The restart of the switch, when it has one and this person may use it. */
function powerCycleRow(model: HeroModel): PageView['actions'] {
  const action = statedPowerCycle(model) ?? null
  return action === null || NO_RESTART.has(model.type) || model.gated.includes('page.powerCycle') ? [] : [{ key: 'power-cycle', actions: [action] }]
}

function swatchesOf(model: HeroModel): readonly ColorSwatch[] {
  const light = partKind(model) === 'light' && !model.gated.includes('page.light') ? statedLight(model) : undefined
  if (light === undefined) return []
  const { current, colors } = light
  return colors.map(({ rgb, call }) => {
    const name = `RGB ${rgb.r} ${rgb.g} ${rgb.b}` // i18n-ok: the notation of a colour, not prose
    return {
      rgb,
      selected: current !== null && current.r === rgb.r && current.g === rgb.g && current.b === rgb.b,
      action: { id: `${SWATCH_ID}.${rgb.r}-${rgb.g}-${rgb.b}`, label: { en: name, it: name }, icon: 'palette', call, emphasis: 'normal', confirm: null },
    }
  })
}

function sirenOf(model: HeroModel): SirenView | null {
  const siren = partKind(model) === 'siren' ? statedSiren(model) : undefined
  if (siren === undefined || model.gated.includes('page.siren')) return null
  // Unknown is not silent: it can be stopped as well.
  const actions = [siren.sounding === true ? null : siren.sound, siren.sounding === false ? null : siren.stop].filter((a): a is HeroAction => a !== null)
  return { offered: actions.map((a) => a.id), actions, sounding: siren.sounding === true, endsAt: siren.endsAt, estimated: siren.estimated, amounts: siren.sound === null ? [] : siren.amounts }
}

function axesOf(model: HeroModel): readonly HeroOscillationAxis[] {
  return partKind(model) !== 'fan' || model.gated.includes('page.fan') || model.gated.includes('fan') ? [] : (model.oscillation ?? [])
}

/** What its device cannot take now. Only a power known to be off holds anything. */
function heldOf(model: HeroModel, adjustments: readonly AdjustBlock[], swatches: number, axes: number): ReadonlySet<string> {
  const kind = partKind(model)
  if (kind === 'lock') return new Set(statedLock(model)?.doorOpen === true ? [LOCK_ID] : [])
  if (kind === 'appliance') return new Set((appliancePartOf(model)?.startBlocked ?? null) === null ? [] : appliancePartOf(model)?.commands.map((c) => c.id).filter(startsCycle))
  // Shown as on the web card, and taken only while it is on.
  if (kind === 'media' && mediaPartOf(model)?.phase === 'off') return new Set(model.rows.flatMap(controlIds))
  if (model.ownPower?.on !== false || (kind !== 'light' && kind !== 'fan' && kind !== 'climate')) return new Set()
  const drawn = adjustments.flatMap((block) => block.controls.map((c) => c.id))
  // A mode chosen while it is off starts it in that mode.
  if (kind === 'climate') return new Set([...drawn.filter((id) => id !== MODE_ID), TARGET_ID, BAND_ID])
  if (kind === 'light') return new Set([...drawn.filter((id) => id === WHITE_ID), ...(swatches === 0 ? [] : [SWATCH_ID])])
  const saved = model.rows.flatMap((row) => row.controls.flatMap((c) => (c.kind === 'action' && c.action.id.startsWith(SAVED_PRESET_PREFIX) ? [c.action.id] : [])))
  return new Set([...drawn, ...saved, ...(axes === 0 ? [] : [AXIS_ID])])
}

function climateOf(model: HeroModel, rows: readonly HeroRow[]): ClimateView | null {
  const part = climatePartOf(model)
  if (part === undefined) return null
  const target = rows.flatMap((row) => row.controls).find((c): c is TargetControl => c.kind === 'slider' && c.id === TARGET_ID) ?? null
  // The last reading of a device that cannot be reached is not the room's now.
  const now = model.state === 'offline' ? { ...part, current: null, humidity: null } : part
  return { part: now, target, bandSettable: (part.band?.call ?? null) !== null && !model.gated.includes('page.climate') }
}

/** The opening of a radiator valve, a dash until it reports. */
function valveValue(model: HeroModel): readonly ValueRow[] {
  const valve = climatePartOf(model)?.valve ?? null
  return valve === null ? [] : [{ key: 'valve', label: { key: 'v2.devicePage.climate.valve' }, value: valve.position === null ? null : `${Math.round(valve.position)}%`, at: null }]
}

/** The programme when it cannot be changed now, and how far the cycle is. */
function applianceValues(model: HeroModel, rows: readonly HeroRow[]): readonly ValueRow[] {
  const part = appliancePartOf(model)
  if (part === undefined) return []
  const chosen = part.program?.options.find((o) => o.id === part.program?.selected)?.label ?? null
  const offered = rows.some((row) => row.id === 'program' && row.controls.length > 0)
  return [
    ...(part.program === null || offered ? [] : [{ key: 'program', label: { key: 'v2.devicePage.appliance.program' }, value: chosen, at: null }]),
    ...(part.progress === null ? [] : [{ key: 'progress', label: { key: 'v2.devicePage.appliance.progress' }, value: `${Math.round(part.progress)}%`, at: null }]),
  ]
}

function seekOf(model: HeroModel, rows: readonly HeroRow[], word: PageWords): SeekView | null {
  const seek = mediaPartOf(model)?.seek ?? null
  // The bar still says where the track is to a person who may not move it.
  if (seek !== null && model.gated.includes('page.media')) {
    const label = word('v2.devicePage.media.position')
    return { control: seekControl(seek, { en: label, it: label }), movable: false, playingSince: seek.playingSince }
  }
  const control = rows.flatMap((row) => row.controls).find((c): c is TargetControl => c.kind === 'slider' && c.id === SEEK_ID)
  return seek === null || control === undefined ? null : { control, movable: true, playingSince: control.value === seek.position ? seek.playingSince : null }
}

/** The channel, whose row has only its two keys, and what is only shown because it cannot be set. */
function mediaValues(model: HeroModel, rows: readonly HeroRow[], locale: HeroLocale): readonly ValueRow[] {
  const part = mediaPartOf(model)
  if (part === undefined) return []
  const channel = model.rows.find((row) => row.id === 'channel')?.status ?? null
  const offered = (id: string): boolean => rows.some((row) => row.controls.some((c) => c.kind !== 'action' && c.id === id))
  const level = part.volume?.level ?? null
  // A player that says where the track is and takes no other place has no bar.
  const progress = part.seek === null && part.phase === 'on' && model.state !== 'offline' ? model.facts.find((fact) => fact.id === 'progress') : undefined
  return [
    ...(progress === undefined ? [] : [{ key: 'position', label: { key: 'v2.devicePage.media.position' }, value: reported(progress.text, locale), at: null }]),
    ...(channel === null ? [] : [{ key: 'channel', label: { key: 'v2.devicePage.row.channel' }, value: reported(channel, locale), at: null }]),
    ...(part.source?.current == null || offered('source.pick') ? [] : [{ key: 'source', label: { key: 'v2.devicePage.media.source' }, value: part.source.current, at: null }]),
    ...(level === null || offered('volume.level') ? [] : [{ key: 'volume', label: { key: 'v2.devicePage.media.volume' }, value: `${Math.round(level)}%`, at: null }]),
  ]
}

/** Said in a place of their own: the headline, the dial, the bar, or a value of the media part. */
const SAID_ELSEWHERE: ReadonlySet<string> = new Set([MODE_ID, TARGET_ID, SEEK_ID, 'volume.level', 'source.pick'])

/** What the controls a person may not use would say. */
function blockedReadings(model: HeroModel, locale: HeroLocale, word: PageWords): readonly ValueRow[] {
  const kind = partKind(model)
  if (kind !== 'climate' && kind !== 'media') return []
  const stateOf = (on: boolean | null): string | null => (on === null ? null : word(on ? 'v2.devicePage.on' : 'v2.devicePage.off'))
  const mute = model.gated.includes('page.media') ? (mediaPartOf(model)?.volume?.mute ?? null) : null
  const rows = model.rows.filter((row) => model.gated.includes(row.id)).flatMap((row) => row.controls)
  return [
    ...(mute === null || !mute.reads ? [] : [{ key: 'volume.mute', label: { key: 'v2.devicePage.media.mute' }, value: stateOf(mute.on), at: null }]),
    ...rows.flatMap((control): readonly ValueRow[] => {
      if (control.kind === 'action' || SAID_ELSEWHERE.has(control.id)) return []
      const row = (value: string | null): readonly ValueRow[] => [{ key: control.id, label: { text: heroText(control.label, locale) }, value, at: null }]
      if (control.kind === 'toggle') return row(stateOf(control.on))
      return control.kind === 'picker' ? row(control.current === null ? null : optionLabel(control, control.current, locale)) : []
    }),
  ]
}

/** Why the machine would refuse the start that is offered, in the hub's words. */
function refusedStart(model: HeroModel, rows: readonly HeroRow[], locale: HeroLocale): PageLabel | null {
  const why = appliancePartOf(model)?.startBlocked ?? null
  const offered = rows.some((row) => row.controls.some((c) => c.kind === 'action' && startsCycle(c.action.id)))
  return why === null || !offered || model.state === 'offline' ? null : { text: heroText(why, locale) }
}

/** The linked contact of a lock: whose it is, and whether it is open. */
function doorValue(model: HeroModel, word: PageWords): readonly ValueRow[] {
  const door = partKind(model) === 'lock' ? (statedLock(model)?.door ?? null) : null
  return door === null ? [] : [{ key: 'door', label: { text: door.name }, value: door.open === null ? null : word(door.open ? 'devices.open' : 'devices.closed'), at: null }]
}

/** A bolt offered in any state (open, jammed, not reported) waits for its door; one that is thrown already is not offered. */
function waitsForDoor(model: HeroModel, rows: readonly HeroRow[]): boolean {
  const lockable = rows.some((row) => row.controls.some((c) => c.kind === 'action' && c.action.id === LOCK_ID))
  return partKind(model) === 'lock' && lockable && statedLock(model)?.doorOpen === true
}

/** The value of a setting in large words, a dash when it is empty; `null` = this is no setting, or it cannot be reached. */
function settingText(model: HeroModel, locale: HeroLocale): string | null {
  if (partKind(model) !== 'control' || model.state === 'offline') return null
  const control = model.rows.flatMap((row) => row.controls).find((c) => c.kind !== 'action' && c.id === SETTING_ID)
  switch (control?.kind) {
    case 'slider':
    case 'number':
      return levelText(control.value, control.unit, locale, control.step ?? 1, statedControl(model)?.precision ?? null)
    case 'picker':
      return control.current === null || control.current === '' ? UNKNOWN : optionLabel(control, control.current, locale)
    case 'text':
      return control.value === null || control.value.trim() === '' ? UNKNOWN : control.value
    default:
      return null
  }
}

type PageWords = (key: string) => string

function switchText(on: boolean | null | undefined, word: PageWords): string | null {
  if (on === undefined) return null
  return on === null ? UNKNOWN : word(on ? 'v2.devicePage.on' : 'v2.devicePage.off')
}
const KEYS: PageWords = (key) => key

export function pageView(model: HeroModel, locale: HeroLocale, word: PageWords = KEYS): PageView {
  const rows = offeredRows(model)
  const lead = headlineMeasurement(model)
  const kind = partKind(model)
  const stated = model.state === 'offline' ? undefined : kind === 'siren' ? statedSiren(model) : (appliancePartOf(model) ?? mediaPartOf(model))
  const on = leadingSwitch(model)
  const headline = stated !== undefined ? heroText(stated.title, locale) : settingText(model, locale) ?? switchText(on, word) ?? (lead === null ? null : measured(lead, locale)) ?? (lead === null || model.state === 'offline' ? heroText(model.title, locale) : '—')
  const subline = sublineOf(model, headline, lead, locale, word)
  // A siren sounds by its own button, which asks; its switch would not.
  const power = kind === 'siren' ? null : powerOf(model, rows)
  const adjustments = adjustmentsOf(rows, power, locale, kind === 'climate' ? TARGET_ID : kind === 'media' ? SEEK_ID : null)
  const swatches = swatchesOf(model)
  const axes = axesOf(model)
  const blocked = blockedIds(model)
  const faulty = isFaulty(model)
  const lit = on === undefined || model.type === 'climate' ? modelLit(model) : on === true
  return {
    headline,
    headlineSince: headlineSinceOf(model, lead),
    subline: subline === headline ? '' : subline,
    problem: runProblemOf(model, locale) ?? faultsOf(model, [headline, subline], locale),
    icon: model.look.icon,
    // A lamp or a fan that is off, or that has not said, has no colour: the hub's tone may still be that of its last reading.
    tone: on === undefined || on === true ? deviceTone(model.look.tone, lit) : 'muted',
    lit,
    faulty,
    offline: model.state === 'offline',
    artworkUrl: model.background.kind === 'artwork' ? model.background.url : null,
    power: power === null ? null : { ...power, solid: isPowerSolid(model, power, lit, faulty) },
    timer: model.timedRun !== null && !model.gated.includes('timed-run'),
    timerUntil: model.gated.includes('timed-run') ? (model.timedRun?.activeUntil ?? null) : null,
    actions: [...powerCycleRow(model), ...rows.flatMap((row, index) => {
      if (row.id === TIMER_ROW) return []
      const actions = row.controls.flatMap((c) => (c.kind === 'action' ? [faulty ? { ...c.action, emphasis: 'normal' as const } : c.action] : []))
      return actions.length === 0 ? [] : [{ key: `${row.id}-${index}`, actions }]
    })],
    adjustments,
    held: new Set([...heldOf(model, adjustments, swatches.length, axes.length), ...blocked]),
    note: waitsForDoor(model, rows) ? { key: 'v2.devicePage.lock.closeDoorFirst' } : (refusedStart(model, rows, locale) ?? (blocked.length === 0 ? null : { key: 'v2.devicePage.readOnly' })),
    progress: model.state === 'offline' ? null : (appliancePartOf(model)?.progress ?? null),
    swatches,
    axes,
    siren: sirenOf(model),
    climate: climateOf(model, rows),
    alarm: kind === 'alarm' && !model.gated.includes('page.alarm') ? (statedAlarm(model) ?? null) : null,
    seek: model.state === 'offline' ? null : seekOf(model, rows, word),
    values: [...switchValue(model, headline, word), ...doorValue(model, word), ...valveValue(model), ...applianceValues(model, rows), ...mediaValues(model, rows, locale), ...blockedReadings(model, locale, word), ...valuesOf(model, rows, lead, [headline, subline], locale)],
  }
}

/** The command a link asks to confirm (`device/<id>?confirm=garage-open`); `null` when this device has none for the word. */
export function linkedAction(model: HeroModel, word: string): HeroAction | null {
  const id = word === 'garage-open' ? 'cover.open' : word === 'garage-close' ? 'cover.close' : null
  if (id === null || model.gated.includes('cover')) return null
  for (const row of model.rows) {
    for (const control of row.controls) if (control.kind === 'action' && control.action.id === id) return control.action
  }
  return null
}
