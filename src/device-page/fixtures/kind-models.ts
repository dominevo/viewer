// i18n-ok-file: invented devices for the screenshots and the specs of the device page; never shown to an operator
/** The kinds a newer hub describes with a page part, in the states each one has. Names and values are invented. */
import type { HeroAction, HeroModel, HeroOscillationAxis } from '@dominevo/types'
import { act, asControl, heater, modelOf, picker, row, slider, switchPower, tx } from './device-models.js'

export type PartModel = HeroModel & { readonly page: Readonly<Record<string, unknown>> }

const NOW = Date.now()
const AGO = NOW - 40 * 60_000
const muted = (model: HeroModel): HeroModel['look'] => ({ ...model.look, tone: 'muted' })
const gated = (model: PartModel, deviceId: number, ids: readonly string[]): PartModel => ({ ...model, deviceId, gated: [...ids] })
const offline = (model: PartModel, deviceId: number): PartModel => ({ ...model, deviceId, state: 'offline', title: tx('Offline', 'Non raggiungibile'), look: muted(model) })

const rgbCall = (r: number, g: number, b: number) => ({ rgb: { r, g, b }, call: { cap: 'color', method: 'setColor', args: { color: { mode: 'rgb', rgb: { r, g, b } } } } })
const light = {
  current: { r: 255, g: 59, b: 48 },
  colors: [rgbCall(255, 59, 48), rgbCall(255, 204, 0), rgbCall(52, 199, 89), rgbCall(0, 122, 255)],
  white: { kelvin: 2700, min: 2700, max: 6500, step: 100, call: { cap: 'color', method: 'setColor', args: { color: { mode: 'mired' } } }, valueArg: 'color.colorTemperature' },
}
const lamp: PartModel = {
  ...modelOf(9130, 'light', 'Sample lamp', ['lightbulb', 'primary'], 'on', tx('On', 'Accesa'), {
    ownPower: switchPower(true),
    timedRun: heater.timedRun,
    rows: [
      row('brightness', 'sun-dim', [slider('brightness.level', tx('Brightness', 'Luminosità'), 72, '%', [0, 100, 1], 'brightness', 'setBrightness', 'level')]),
      row('color', 'palette', [asControl(act('color.warm', tx('Warm white', 'Bianco caldo'), 'sun', 'color', 'setColor'))]),
    ],
  }),
  page: { since: AGO, powerCycle: null, light },
}
const lampOff: PartModel = { ...lamp, deviceId: 9131, state: 'off', title: tx('Off', 'Spenta'), look: muted(lamp), ownPower: switchPower(false) }
const lampUnknown: PartModel = { ...lampOff, deviceId: 9132, state: 'unknown', title: tx('—'), ownPower: switchPower(null), page: { ...lamp.page, light: { ...light, current: null, white: { ...light.white, kelvin: null } } } }

const LOCK = act('lock.lock', tx('Lock', 'Chiudi'), 'lock', 'lock-control', 'lock', { emphasis: 'primary' })
const UNLOCK = act('lock.unlock', tx('Unlock', 'Sblocca'), 'lock-open', 'lock-control', 'unlock', { emphasis: 'primary', confirm: 'unlock' })
const LATCH = act('lock.open', tx('Open latch', 'Apri lo scrocco'), 'door-open', 'lock-control', 'open', { confirm: 'press' })
const plain = (action: HeroAction): HeroAction => ({ ...action, emphasis: 'normal' })
const DOOR = 'Sample door'
const lockIn = (deviceId: number, state: HeroModel['state'], title: ReturnType<typeof tx>, tone: HeroModel['look']['tone'], actions: readonly HeroAction[], page: Readonly<Record<string, unknown>>): PartModel => ({
  ...modelOf(deviceId, 'lock', 'Sample lock', ['lock', tone], state, title, { rows: [row('lock', 'lock', actions.map(asControl), { status: title })] }),
  page: { lock: page },
})
const lock = lockIn(9140, 'on', tx('Locked', 'Chiusa'), 'success', [UNLOCK, plain(LATCH)], { door: { name: DOOR, open: false }, doorOpen: false, latch: LATCH })

const axis = (name: 'horizontal' | 'vertical', part: Partial<HeroOscillationAxis>): HeroOscillationAxis => ({
  axis: name,
  label: name === 'horizontal' ? tx('Horizontal', 'Orizzontale') : tx('Vertical', 'Verticale'),
  icon: name === 'horizontal' ? 'move-horizontal' : 'move-vertical',
  oscillating: true,
  sweepFrom: -45,
  sweepTo: 45,
  angle: null,
  min: -75,
  max: 75,
  step: 5,
  minSpan: 30,
  spanOptions: [30, 60, 90, 120],
  spans: [30, 60, 90, 120].map((span) => ({ span, sweepFrom: -span / 2, sweepTo: span / 2, selected: span === 90 })),
  from: { value: -45, minus: -50, plus: -40 },
  to: { value: 45, minus: 40, plus: 50 },
  fixed: null,
  ...part,
})
const fan: PartModel = {
  ...modelOf(9160, 'fan', 'Sample fan', ['fan', 'info'], 'on', tx('On', 'Acceso'), {
    ownPower: switchPower(true),
    timedRun: heater.timedRun,
    measurements: [],
    sideTiles: { left: [{ label: tx('Oscillation', 'Oscillazione'), value: tx('Yes', 'Sì') }], right: [{ label: tx('Temperature', 'Temperatura'), value: tx('23.4°', '23,4°') }, { label: tx('Humidity', 'Umidità'), value: tx('48%') }] },
    oscillation: [axis('horizontal', {}), axis('vertical', { oscillating: false, spans: [], from: null, to: null, angle: 15, fixed: { value: 15, minus: 10, plus: null } })],
    rows: [
      row('fan', 'fan', [
        slider('fan.speed', tx('Speed', 'Velocità'), 40, '%', [0, 100, 5], 'fan-control', 'setPercentage', 'speed'),
        picker('fan.preset', tx('Mode', 'Modalità'), 'natural', { natural: tx('Natural', 'Naturale'), sleep: tx('Sleep', 'Notte'), auto: tx('Auto', 'Automatica') }, 'fan-control', 'setPreset', 'preset'),
        picker('fan.direction', tx('Direction', 'Direzione'), 'forward', { forward: tx('forward'), reverse: tx('reverse') }, 'fan-control', 'setDirection', 'direction'),
      ]),
    ],
  }),
  page: { since: AGO, powerCycle: null, fan: { saved: [{ id: 'night', name: 'Quiet night', call: { cap: 'fan-presets', method: 'applyPreset', args: { presetId: 'night' } } }] } },
}

const controlOf = (deviceId: number, title: ReturnType<typeof tx>, control: Parameters<typeof row>[2][number], unit: string | null): PartModel => ({
  ...modelOf(deviceId, 'control', 'Sample setting', ['sliders-horizontal', 'primary'], 'on', title, { rows: [row('control', 'sliders-horizontal', [control])] }),
  page: { since: AGO, control: { unit, precision: null, dateTime: null } },
})
const VALUE = tx('Value', 'Valore')
const setValue = (kind: string) => ({ cap: 'control', method: 'setValue', args: { control: { kind } } })
const number = controlOf(9150, tx('1.8 bar', '1,8 bar'), { kind: 'slider', id: 'control.value', label: VALUE, value: 1.8, min: 0.5, max: 3, step: 0.1, unit: '', call: setValue('numeric'), valueArg: 'control.value' }, 'bar')
const freeNumber = controlOf(9151, tx('120 s'), { kind: 'number', id: 'control.value', label: VALUE, value: 120, step: 10, unit: '', call: setValue('numeric'), valueArg: 'control.value' }, 's')

const SOUND = act('siren.sound', tx('Sound', 'Suona'), 'siren', 'siren', 'trigger', { emphasis: 'primary', confirm: 'press' })
const STOP = act('siren.stop', tx('Stop', 'Ferma'), 'square', 'siren', 'stop')
const sirenPart = { sounding: false, title: tx('Silent', 'Silenziosa'), endsAt: null, estimated: false, sound: SOUND, stop: STOP, amounts: [{ arg: 'durationSeconds', values: [5, 10, 30, 60] }, { arg: 'plays', values: [1, 2, 3] }] }
const siren: PartModel = { ...modelOf(9170, 'siren', 'Sample siren', ['siren', 'muted'], 'off', tx('Off', 'Spenta'), { ownPower: switchPower(false) }), page: { siren: sirenPart } }

export const KIND_SAMPLES = {
  lamp,
  lampOff,
  lampUnknown,
  lampOffline: offline(lamp, 9133),
  lampGated: gated(lamp, 9134, ['own-power', 'timed-run', 'brightness', 'color', 'page.light']),
  lock,
  lockOpenDoor: lockIn(9141, 'standby', tx('Unlocked', 'Aperta'), 'warning', [LOCK, plain(LATCH)], { door: { name: DOOR, open: true }, doorOpen: true, latch: LATCH }),
  lockJammed: lockIn(9142, 'alert', tx('Jammed', 'Bloccata'), 'danger', [plain(UNLOCK), plain(LOCK)], { door: null, doorOpen: false, latch: null }),
  lockMoving: lockIn(9143, 'running', tx('Unlocking', 'Si sta aprendo'), 'info', [], { door: null, doorOpen: false, latch: LATCH }),
  lockUnknown: lockIn(9144, 'unknown', tx('—'), 'muted', [plain(LOCK), plain(UNLOCK)], { door: { name: DOOR, open: null }, doorOpen: false, latch: LATCH }),
  lockGated: gated(lock, 9145, ['lock', 'page.lock']),
  number,
  freeNumber,
  select: controlOf(9152, tx('Eco'), picker('control.value', VALUE, 'eco', { eco: tx('Eco'), comfort: tx('Comfort'), away: tx('Away', 'Fuori casa'), boost: tx('Boost'), night: tx('Night', 'Notte') }, 'control', 'setValue', 'control.value'), null),
  text: controlOf(9153, tx('Welcome home', 'Bentornati a casa'), { kind: 'text', id: 'control.value', label: VALUE, value: 'Bentornati a casa', call: setValue('text'), valueArg: 'control.value' }, null),
  numberGated: gated(number, 9154, ['control', 'page.control']),
  fan,
  fanOff: { ...fan, deviceId: 9161, state: 'off', title: tx('Off', 'Spento'), look: muted(fan), ownPower: switchPower(false) },
  fanUnknown: { ...fan, deviceId: 9162, state: 'unknown', title: tx('—'), look: muted(fan), ownPower: switchPower(null) },
  fanGated: gated(fan, 9163, ['own-power', 'timed-run', 'fan', 'page.fan']),
  siren,
  sirenSounding: { ...siren, deviceId: 9171, state: 'alert', look: { ...siren.look, tone: 'danger' }, ownPower: switchPower(true), page: { siren: { ...sirenPart, sounding: true, title: tx('Sounding', 'Suona'), endsAt: NOW + 100_000, estimated: true } } },
  sirenUnknown: { ...siren, deviceId: 9172, state: 'unknown', ownPower: null, page: { siren: { ...sirenPart, sounding: null, title: tx('—') } } },
  sirenGated: gated(siren, 9173, ['own-power', 'page.siren']),
} as const satisfies Readonly<Record<string, PartModel>>
export type KindSample = keyof typeof KIND_SAMPLES
