// i18n-ok-file: invented devices for the screenshots and the specs of the device page; never shown to an operator
/** Hero models as the hub sends them, one per kind the page draws, with invented names and values. */
import type { HeroAction, HeroControl, HeroModel, HeroRow, HeroText } from '@dominevo/types'

export const tx = (en: string, it: string = en): HeroText => ({ en, it })

type Icon = HeroModel['look']['icon']
type Tone = HeroModel['look']['tone']

export function act(id: string, label: HeroText, icon: Icon, cap: string, method: string, extra: Partial<HeroAction> = {}): HeroAction {
  return { id, label, icon, call: { cap, method, args: {} }, emphasis: 'normal', confirm: null, ...extra }
}

export const asControl = (action: HeroAction): HeroControl => ({ kind: 'action', action })

export function slider(id: string, label: HeroText, value: number | null, unit: string, range: readonly [number, number, number], cap: string, method: string, valueArg: string): HeroControl {
  const [min, max, step] = range
  return { kind: 'slider', id, label, value, min, max, step, unit, call: { cap, method, args: {} }, valueArg }
}

export function picker(id: string, label: HeroText, current: string | null, options: Readonly<Record<string, HeroText>>, cap: string, method: string, valueArg: string): HeroControl {
  return { kind: 'picker', id, label, current, options: Object.keys(options), optionLabels: { ...options }, call: { cap, method, args: {} }, valueArg }
}

const ON = tx('Turn on', 'Accendi')
const OFF = tx('Turn off', 'Spegni')
const MODE = tx('Mode', 'Modalità')

export function modelOf(deviceId: number, type: string, name: string, look: readonly [Icon, Tone], state: HeroModel['state'], title: HeroText, part: Partial<HeroModel> = {}): HeroModel {
  return {
    deviceId,
    type,
    role: null,
    name,
    state,
    stateAssumed: false,
    look: { icon: look[0], tone: look[1], background: 'plain', animation: 'none' },
    background: { kind: 'state', token: 'plain', animation: 'none' },
    scene: { id: 'generic', mode: null, level: null },
    facts: [],
    sideTiles: { left: [], right: [] },
    title,
    badges: [],
    remote: null,
    historyLabel: tx('History', 'Storico'),
    consumables: null,
    consumption: null,
    ownPower: null,
    timedRun: null,
    powerSupply: null,
    rows: [],
    gated: [],
    provenance: [],
    ...part,
  }
}

export const row = (id: HeroRow['id'], icon: HeroRow['icon'], controls: readonly HeroControl[], part: Partial<HeroRow> = {}): HeroRow => ({ id, icon, status: null, controls: [...controls], ...part })

/** The id the hub gives a tile or a detail; the published types do not name it yet. */
export const named = <T extends object>(id: string, part: T): T & { readonly id: string } => ({ ...part, id })

export const switchPower = (on: boolean | null): HeroModel['ownPower'] => ({ source: 'switch', on, assumed: false, turnOn: act('own-power.on', ON, 'power', 'switch', 'setOn'), turnOff: act('own-power.off', OFF, 'power', 'switch', 'setOff') })

const supply = (on: boolean | null): HeroModel['powerSupply'] => ({
  on,
  confirmOffWhileRunning: false,
  running: null,
  powerOn: act('power-supply.on', tx('Power on', 'Accendi'), 'plug', 'power-source', 'powerOn'),
  powerOff: act('power-supply.off', tx('Power off', 'Spegni'), 'plug', 'power-source', 'powerOff'),
  restart: act('power-supply.restart', tx('Restart', 'Riavvia'), 'rotate-cw', 'power-source', 'forceRestart'),
})

export const heater = modelOf(9101, 'switch', 'Study heater', ['heater', 'heat'], 'running', tx('On', 'Acceso'), {
  role: 'switch-heater',
  ownPower: switchPower(true),
  timedRun: { activeUntil: null, quickRun: { duration: 30, unit: 'min' }, run: act('timed-run.run', tx('Run'), 'timer', 'timed-run', 'runFor'), cancel: act('timed-run.cancel', tx('Stop'), 'square', 'timed-run', 'cancel'), remaining: null },
  consumption: { kind: 'power', watts: 1180, detail: [named('voltage', { label: tx('Voltage', 'Tensione'), value: 231, unit: 'V' }), named('current', { label: tx('Current', 'Corrente'), value: 5.1, unit: 'A' }), named('energy', { label: tx('Energy', 'Energia totale'), value: 42, unit: 'kWh' })] },
  rows: [row('run-for', 'timer', [asControl(act('timed-run.run', tx('Run'), 'timer', 'timed-run', 'runFor'))])],
  powerSupply: supply(true),
})

/** The page parts a newer hub sends; the published types do not declare them yet. */
type WithPage = HeroModel & { readonly page: { readonly since?: number; readonly powerCycle: HeroAction | null } }

const POWER_CYCLE = act('switch.power-cycle', tx('Restart', 'Riavvia'), 'rotate-cw', 'switch', 'powerCycle', { confirm: 'press' })

export const plug: WithPage = {
  ...modelOf(9120, 'switch', 'Sample plug', ['plug', 'primary'], 'on', tx('On', 'Accesa'), {
    ownPower: switchPower(true),
    timedRun: heater.timedRun,
    consumption: heater.consumption,
    rows: heater.rows,
  }),
  page: { since: Date.now() - 25 * 60_000, powerCycle: POWER_CYCLE },
}
export const plugOff: WithPage = { ...plug, deviceId: 9121, state: 'off', title: tx('Off', 'Spenta'), look: { ...plug.look, tone: 'muted' }, ownPower: switchPower(false), consumption: null, page: { ...plug.page, powerCycle: null } }
export const plugUnknown: WithPage = { ...plugOff, deviceId: 9122, state: 'unknown', title: tx('—'), ownPower: switchPower(null), page: { powerCycle: POWER_CYCLE } }
export const plugOffline: WithPage = { ...plug, deviceId: 9123, state: 'offline', title: tx('Offline', 'Non raggiungibile'), look: { ...plug.look, tone: 'muted' } }
/** The person may look and not act. */
export const plugGated: WithPage = { ...plug, deviceId: 9124, gated: ['own-power', 'timed-run', 'run-for', 'page.powerCycle'] }

export const waterHeater = modelOf(9102, 'water-heater', 'Sample boiler', ['droplets', 'heat'], 'on', tx('48°'), {
  facts: [{ id: 'climate', icon: null, text: tx('Heating to 55°', 'Riscalda fino a 55°'), tone: 'heat' }],
  ownPower: { ...switchPower(true)!, source: 'climate-control' },
  rows: [
    row('climate-mode', 'droplets', [
      picker('water-heater.mode', MODE, 'eco', { eco: tx('Eco'), comfort: tx('Comfort'), boost: tx('Boost') }, 'water-heater', 'setOperationMode', 'mode'),
      { kind: 'toggle', id: 'water-heater.away', label: tx('Away', 'Fuori casa'), on: false, turnOn: act('away.on', ON, 'plane', 'water-heater', 'setAway'), turnOff: act('away.off', OFF, 'plane', 'water-heater', 'setAway') },
    ]),
    row('setpoint', 'thermometer', [slider('climate.target', tx('Temperature', 'Temperatura'), 55, '°', [30, 70, 1], 'water-heater', 'setTargetTemperature', 'temperature')]),
  ],
  sideTiles: { left: [{ label: tx('Water', 'Acqua'), value: tx('48°') }], right: [] },
  consumables: { items: [{ key: 'anode', label: 'Anode', level: 8, needsAttention: true }, { key: 'filter', label: 'Filter', level: 64, needsAttention: false }], attention: 1 },
  powerSupply: supply(true),
})

export const cover = modelOf(9103, 'cover', 'Sample blind', ['blinds', 'primary'], 'on', tx('Open', 'Aperta'), {
  facts: [{ id: 'level', icon: null, text: tx('60%'), tone: 'primary' }],
  badges: [{ id: 'battery', icon: 'battery', tone: 'success', value: 82, label: tx('Battery 82%', 'Batteria 82%') }],
  rows: [
    row('cover', 'blinds', [
      asControl(act('cover.open', tx('Open', 'Apri'), 'arrow-up', 'cover', 'open')),
      asControl(act('cover.stop', tx('Stop', 'Ferma'), 'square', 'cover', 'stop')),
      asControl(act('cover.close', tx('Close', 'Chiudi'), 'arrow-down', 'cover', 'close')),
      slider('cover.position', tx('Position', 'Posizione'), 60, '%', [0, 100, 1], 'cover', 'setPosition', 'position'),
      slider('cover.tilt', tx('Tilt', 'Inclinazione'), 35, '%', [0, 100, 1], 'cover', 'setTiltPosition', 'position'),
    ], { placement: 'scene' }),
  ],
})

/** Moves a way in: every command asks, and it takes no position. */
export const garage: HeroModel = { ...cover, deviceId: 9111, role: 'cover-garage', name: 'Sample garage', look: { ...cover.look, icon: 'warehouse' }, title: tx('Closed', 'Chiusa'), state: 'off', facts: [{ id: 'level', icon: null, text: tx('0%'), tone: 'primary' }], sideTiles: { left: [{ label: tx('Opening', 'Apertura'), value: tx('0%') }], right: [] } }

export const vacuum = modelOf(9104, 'vacuum', 'Sample robot', ['bot', 'primary'], 'running', tx('Cleaning', 'Pulizia in corso'), {
  // A robot reports its own battery: the hub sends it as a fact, with no badge.
  facts: [{ id: 'battery', icon: 'battery', text: tx('Battery 71%', 'Batteria 71%'), tone: 'success' }, { id: 'progress', icon: null, text: tx('45%'), tone: 'primary' }],
  rows: [
    row('vacuum', 'bot', [
      asControl(act('vacuum.pause', tx('Pause', 'Pausa'), 'pause', 'vacuum-control', 'pause', { emphasis: 'primary' })),
      asControl(act('vacuum.base', tx('Return to base', 'Torna alla base'), 'house', 'vacuum-control', 'returnToBase')),
      asControl(act('vacuum.locate', tx('Locate', 'Trova'), 'map-pin', 'vacuum-control', 'locate')),
    ], { placement: 'scene' }),
    row('vacuum-suction', 'bot', [{ kind: 'picker', id: 'vacuum.suction', label: tx('Suction', 'Aspirazione'), current: 'standard', options: ['quiet', 'standard', 'strong', 'max', 'custom_mode'], call: { cap: 'vacuum-control', method: 'setFanSpeed', args: {} }, valueArg: 'speed' }]),
  ],
  consumables: { items: [{ key: 'brush', label: 'Main brush', level: 64, needsAttention: false }], attention: 0 },
})

export const humidifier = modelOf(9105, 'humidifier', 'Sample humidifier', ['droplets', 'info'], 'running', tx('Humidifying', 'Sta umidificando'), {
  facts: [{ id: 'level', icon: null, text: tx('48%'), tone: 'info' }],
  sideTiles: { left: [], right: [named('humidifier.target', { label: tx('Target', 'Obiettivo'), value: tx('55%') })] },
  rows: [
    row('humidifier', 'droplets', [
      { kind: 'toggle', id: 'humidifier.power', label: tx('Power', 'Accensione'), on: true, turnOn: act('humidifier.on', ON, 'power', 'humidifier', 'setOn'), turnOff: act('humidifier.off', OFF, 'power-off', 'humidifier', 'setOn') },
      slider('humidifier.target', tx('Target', 'Obiettivo'), 55, '%', [30, 80, 1], 'humidifier', 'setTargetHumidity', 'humidity'),
      picker('humidifier.mode', MODE, 'auto', { auto: tx('Auto'), sleep: tx('Sleep', 'Notte'), boost: tx('Boost') }, 'humidifier', 'setMode', 'mode'),
    ]),
  ],
})

export const heatPump = modelOf(9106, 'heat-pump', 'Sample heat pump', ['air-vent', 'heat'], 'running', tx('Heating', 'Riscalda'), {
  caption: tx('Circuit A', 'Circuito A'),
  sideTiles: { left: [{ label: tx('Supply', 'Mandata'), value: tx('35°') }, { label: tx('Return', 'Ritorno'), value: tx('30°') }], right: [{ label: tx('Outdoor', 'Esterno'), value: tx('7°') }] },
  rows: [
    row('circuit', 'heater', [picker('heat-pump.a.mode', MODE, 'normal', { normal: tx('Normal', 'Normale'), high: tx('High', 'Alto') }, 'heat-pump', 'setCircuitMode', 'mode')], { label: tx('Circuit A', 'Circuito A'), status: tx('35° (36°)') }),
    row('circuit', 'heater', [picker('heat-pump.b.mode', MODE, null, { normal: tx('Normal', 'Normale'), high: tx('High', 'Alto') }, 'heat-pump', 'setCircuitMode', 'mode')], { label: tx('Circuit B', 'Circuito B'), status: tx('—') }),
    row('heat-pump-power', 'zap', [], { pills: [{ icon: 'zap', text: tx('0.9 kW', '0,9 kW'), tone: 'primary' }, { icon: 'heater', text: tx('4.1 kW', '4,1 kW'), tone: 'heat' }] }),
    row('system-mode', 'moon', [picker('heat-pump.system.silent', tx('Silent', 'Silenzioso'), 'off', { off: tx('Off', 'Spento'), low: tx('Low', 'Basso'), high: tx('High', 'Alto') }, 'heat-pump', 'setSystem', 'patch.silent')], { group: tx('System', 'Sistema'), label: tx('Silent', 'Silenzioso') }),
  ],
  consumption: { kind: 'power', watts: 912, detail: [] },
})

export const automation = modelOf(9107, 'automation', 'Sample routine', ['workflow', 'primary'], 'on', tx('Enabled', 'Attiva'), {
  facts: [{ id: 'last-run', icon: null, text: tx('2 h ago', '2 h fa'), tone: 'muted' }],
  rows: [
    row('automation', 'workflow', [
      { kind: 'toggle', id: 'automation.enabled', label: tx('Enabled', 'Attiva'), on: true, turnOn: act('automation.enable', tx('Enable', 'Attiva'), 'power', 'automation-control', 'enable'), turnOff: act('automation.disable', tx('Disable', 'Disattiva'), 'power-off', 'automation-control', 'disable') },
      asControl(act('automation.trigger', tx('Run now', 'Esegui ora'), 'play', 'automation-control', 'trigger')),
    ]),
  ],
})

export const failedAutomation: HeroModel = {
  ...automation,
  deviceId: 9112,
  name: 'Sample evening routine',
  state: 'alert',
  look: { ...automation.look, tone: 'danger' },
  title: tx('Failed', 'Non riuscita'),
  rows: automation.rows.map((r) => ({ ...r, status: tx('Failed · Ran 2 h ago · The lamp did not answer · timeout', 'Non riuscita · Eseguita 2 h fa · The lamp did not answer · timeout') })),
}

export const button = modelOf(9108, 'button', 'Sample button', ['mouse-pointer-click', 'primary'], 'idle', tx('Ready', 'Pronto'), {
  rows: [row('button', 'mouse-pointer-click', [asControl(act('button.press', tx('Press', 'Premi'), 'mouse-pointer-click', 'button', 'press', { emphasis: 'primary', confirm: 'press' }))])],
})

export const sensor = modelOf(9109, 'sensor', 'Sample sensor', ['thermometer', 'heat'], 'on', tx('19.5°'), {
  measurements: [
    { quantity: 'temperature', reading: { value: 19.5, quantity: 'temperature' }, icon: 'thermometer', value: tx('19.5', '19,5'), unit: '°C', band: 'mild', level: null, word: tx('Mild', 'Mite'), tone: 'primary', since: null, sinceKind: 'updated', historyKey: 'cap:temperature-sensor.celsius' },
    { quantity: 'humidity', reading: { value: 48, quantity: 'humidity' }, icon: 'droplets', value: tx('48'), unit: '%', band: null, level: 0.48, word: tx('Comfortable', 'Buona'), tone: 'info', since: null, sinceKind: 'updated', historyKey: 'cap:humidity-sensor.percent' },
  ],
  sideTiles: { left: [named('temperature', { label: tx('Temperature', 'Temperatura'), value: tx('19.5°', '19,5°') }), named('humidity', { label: tx('Humidity', 'Umidità'), value: tx('48%') })], right: [] },
  badges: [{ id: 'battery', icon: 'battery', tone: 'success', value: 82, label: tx('Battery 82%') }, { id: 'network-link', icon: 'wifi', tone: 'success', value: 64, label: tx('Zigbee') }],
})

export const unknownHeater: HeroModel = { ...heater, deviceId: 9110, name: 'Silent heater', state: 'unknown', title: tx('—'), look: { ...heater.look, tone: 'muted' }, ownPower: switchPower(null), consumption: null, timedRun: null, rows: [], powerSupply: supply(null) }

export const SAMPLE_MODELS = { heater, waterHeater, cover, garage, vacuum, humidifier, heatPump, automation, failedAutomation, button, sensor, unknownHeater, plug, plugOff, plugUnknown, plugOffline, plugGated } as const satisfies Readonly<Record<string, HeroModel>>
export type SampleModel = keyof typeof SAMPLE_MODELS
