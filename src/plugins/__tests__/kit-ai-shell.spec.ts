import { describe, expect, it } from 'vitest'
import { assembleAiEngines, type AiShellEngines } from '../kit-ai-engines.js'
import { createAiShell, type AiShell, type AiShellChoice, type AiShellSettingsPort } from '../kit-ai-shell.js'
import { MODAL_DISMISS_SETTLE_MS } from '../../activity/present-after-dismiss.js'
import { fakeAiTimers, type FakeAiTimers } from './kit-ai-fake-timers.js'
import {
  deviceReady,
  fakeAiLog,
  fakeConsentStore,
  fakeDeviceEngine,
  fakeHubEngine,
  flush,
  hubReady,
  type FakeAiLog,
  type FakeConsentStore,
  type FakeDeviceEngine,
  type FakeHubEngine,
  type FakeSchema,
} from './kit-ai-fakes.js'
import { fakeAppleNative, MODEL_AVAILABLE, TRANSLATOR_AVAILABLE, type FakeAppleNative } from './kit-ai-apple-native-fake.js'
import type { AiGenerateInput, AiRequirement } from '../kit-ai-types.js'

const ALICE = 'hub-a:alice'
const BOB = 'hub-a:bob'
const ALICE_ELSEWHERE = 'hub-b:alice'
const WANT: AiRequirement = { task: 'generate', languages: ['de'] }
const ASK: AiGenerateInput = { prompt: 'Wo ist das Paket', languages: ['de'] }
const DONE = { status: 'done' as const, value: { text: 'Im Flur', truncated: false } }

interface FakeSettings {
  readonly port: AiShellSettingsPort
  put(person: string, choice: AiShellChoice): void
  failReads(on: boolean): void
  reads(): number
  readonly writes: { readonly person: string; readonly choice: AiShellChoice }[]
}

function fakeSettings(): FakeSettings {
  let stored: Readonly<Record<string, AiShellChoice>> = {}
  let failing = false
  let reads = 0
  const writes: { readonly person: string; readonly choice: AiShellChoice }[] = []
  return {
    writes,
    put(person, choice) {
      stored = { ...stored, [person]: choice }
    },
    failReads(on) {
      failing = on
    },
    reads: () => reads,
    port: {
      async read(person) {
        reads += 1
        if (failing) throw new Error('storage read failed')
        return stored[person] ?? { enabled: true, engineChoice: 'automatic' }
      },
      async write(person, choice) {
        writes.push({ person, choice })
        stored = { ...stored, [person]: choice }
      },
    },
  }
}

interface Rig {
  readonly shell: AiShell<FakeSchema>
  readonly device: FakeDeviceEngine
  readonly hub: FakeHubEngine
  readonly log: FakeAiLog
  readonly clock: FakeAiTimers
  readonly consent: FakeConsentStore
  readonly settings: FakeSettings
  readonly loads: () => number
  readonly disposed: () => number
  /** Every answer the engines were given about where a run may go, in order. */
  readonly used: () => readonly string[]
  /** What the engines' own `subscribe` would call. */
  engineChanged(): void
  setNow(ms: number): void
}

interface RigOptions {
  readonly nativeModals?: boolean
  readonly load?: () => AiShellEngines<FakeSchema>
}

function rig(options: RigOptions = {}): Rig {
  const device = fakeDeviceEngine('device-model', deviceReady())
  const hub = fakeHubEngine(hubReady('hub-local'))
  const log = fakeAiLog()
  const clock = fakeAiTimers()
  const consent = fakeConsentStore()
  const settings = fakeSettings()
  let loads = 0
  let disposed = 0
  let now = 1_000
  let listeners: readonly (() => void)[] = []
  let used: readonly string[] = []
  const load =
    options.load ??
    ((): AiShellEngines<FakeSchema> => ({
      engines: [device.engine, hub.engine],
      subscribe(listener) {
        listeners = [...listeners, listener]
        return () => {
          listeners = listeners.filter((other) => other !== listener)
        }
      },
      use(places) {
        used = [...used, places.join('+')]
      },
      dispose() {
        disposed += 1
      },
    }))
  const shell = createAiShell<FakeSchema>({
    loadEngines: () => {
      loads += 1
      return load()
    },
    consentStore: consent.store,
    settings: settings.port,
    validate: () => true,
    now: () => now,
    log: log.sink,
    timers: clock.timers,
    nativeModals: options.nativeModals ?? false,
  })
  return {
    shell,
    device,
    hub,
    log,
    clock,
    consent,
    settings,
    loads: () => loads,
    disposed: () => disposed,
    used: () => used,
    engineChanged: () => listeners.forEach((listener) => listener()),
    setNow(ms) {
      now = ms
    },
  }
}

/** A shell with a person whose settings and consent were read, a sheet host, and engines loaded. */
async function ready(options: RigOptions = {}, person = ALICE): Promise<Rig> {
  const made = rig(options)
  made.shell.setSheetHost(true)
  made.shell.setPerson(person)
  made.shell.start()
  await flush()
  return made
}

async function appleRig(native: FakeAppleNative | null, os = 'ios'): Promise<Rig> {
  return ready({ load: () => assembleAiEngines<FakeSchema>({ os, loadNative: () => native?.native ?? null, hub: null, log: null }) })
}

describe('one owner for the whole shell', () => {
  it('loads the engines once for two apps, and not before someone asks', async () => {
    const made = rig()
    const first = made.shell.attach('app-a')
    const second = made.shell.attach('app-a')
    expect(made.loads()).toBe(0)
    // Reading the availability is a render: it loads nothing.
    expect(first.availability(WANT)).toEqual({ state: 'unknown' })
    expect(made.loads()).toBe(0)
    made.shell.start()
    made.shell.start()
    second.generate(ASK).cancel()
    expect(made.loads()).toBe(1)
  })

  it('asks the system for each status once, however many apps there are', async () => {
    const native = fakeAppleNative()
    native.answer('modelStatus', MODEL_AVAILABLE)
    native.answer('translatorStatus', TRANSLATOR_AVAILABLE)
    const made = await appleRig(native)
    const first = made.shell.attach('app-a')
    const second = made.shell.attach('app-a')
    made.shell.start()
    expect(first.availability(WANT).state).toBe('available')
    expect(second.availability({ task: 'translate', from: 'it', to: 'de' }).state).toBe('available')
    expect(native.of('modelStatus')).toHaveLength(1)
    expect(native.of('translatorStatus')).toHaveLength(1)
  })

  it('answers the second app busy while the first holds the one model of the device', async () => {
    const made = await ready()
    const first = made.shell.attach('app-a').generate(ASK)
    const second = made.shell.attach('app-a').generate(ASK)
    expect(await second.result).toEqual({ status: 'busy' })
    made.device.runs.generate[0]?.finish(DONE)
    expect(await first.result).toMatchObject({ status: 'done', reach: 'device', text: 'Im Flur' })
    expect(made.device.runs.total()).toBe(1)
  })

  it('hands a chat to the engine’s chat and to no other verb', async () => {
    const device = fakeDeviceEngine('device-model', deviceReady(), { chat: true })
    const made = await ready({ load: () => ({ engines: [device.engine], subscribe: () => () => undefined, use: () => undefined, dispose: () => undefined }) })
    const run = made.shell.attach('app-a').chat({ turns: [{ role: 'person', text: 'Wo ist das Paket' }], languages: ['de'], onProgress: () => undefined })
    expect(device.runs.chat).toHaveLength(1)
    expect(device.runs.total()).toBe(1)
    device.runs.chat[0]?.finish(DONE)
    expect(await run.result).toEqual({ status: 'done', reach: 'device', text: 'Im Flur', truncated: false, droppedTurns: 0 })
  })

  it('stops everything on teardown and loads again for the next shell host', async () => {
    const made = await ready()
    const run = made.shell.attach('app-a').generate(ASK)
    made.shell.stop()
    expect(await run.result).toEqual({ status: 'cancelled' })
    expect(made.disposed()).toBe(1)
    made.shell.start()
    expect(made.loads()).toBe(2)
  })
})

describe('the lifetime of an app', () => {
  it('cancels its runs when it is hidden or in the background, and starts none while it is', async () => {
    const made = await ready()
    const app = made.shell.attach('app-a')
    const run = app.generate(ASK)
    app.setActive(false)
    expect(await run.result).toEqual({ status: 'cancelled' })
    expect(made.device.runs.generate[0]?.cancels()).toBe(1)
    expect(await app.generate(ASK).result).toEqual({ status: 'cancelled' })
    expect(made.device.runs.total()).toBe(1)
  })

  it('cancels its runs when its frame unmounts, and leaves the other app alone', async () => {
    const made = rig()
    made.settings.put(ALICE, { enabled: true, engineChoice: 'hub' })
    made.consent.put(ALICE, { version: 1, granted: ['hub-local'] })
    made.shell.setPerson(ALICE)
    made.shell.start()
    await flush()
    const gone = made.shell.attach('app-a')
    const stays = made.shell.attach('app-a')
    const ended = gone.generate(ASK)
    const kept = stays.generate(ASK)
    gone.detach()
    expect(await ended.result).toEqual({ status: 'cancelled' })
    made.hub.runs.generate[1]?.finish(DONE)
    expect(await kept.result).toMatchObject({ status: 'done', reach: 'hub-local' })
    expect(await gone.generate(ASK).result).toEqual({ status: 'cancelled' })
  })
})

describe('the person', () => {
  it('cancels every run when the person changes, and when the hub does', async () => {
    for (const next of [BOB, ALICE_ELSEWHERE, null]) {
      const made = await ready()
      const run = made.shell.attach('app-a').generate(ASK)
      made.shell.setPerson(next)
      expect(await run.result).toEqual({ status: 'cancelled' })
      expect(made.device.runs.generate[0]?.cancels()).toBe(1)
    }
  })

  it('declines an open consent sheet when the person changes, and carries nothing over', async () => {
    const made = rig()
    made.settings.put(ALICE, { enabled: true, engineChoice: 'hub' })
    made.settings.put(BOB, { enabled: true, engineChoice: 'hub' })
    made.shell.setSheetHost(true)
    made.shell.setPerson(ALICE)
    made.shell.start()
    await flush()
    const app = made.shell.attach('app-a')
    expect(app.availability(WANT)).toEqual({ state: 'consent-needed', reach: 'hub-local' })
    const asked = app.requestConsent(WANT)
    await flush()
    expect(made.shell.sheet()).toMatchObject({ reach: 'hub-local', fellBack: false })
    made.shell.setPerson(BOB)
    expect(await asked).toBe('declined')
    expect(made.shell.sheet()).toBeNull()
    await flush()
    expect(made.consent.writes).toEqual([])
    expect(app.availability(WANT)).toEqual({ state: 'consent-needed', reach: 'hub-local' })
  })

  it('never shows one person what another agreed to', async () => {
    const made = rig()
    made.settings.put(ALICE, { enabled: true, engineChoice: 'hub' })
    made.settings.put(BOB, { enabled: true, engineChoice: 'hub' })
    made.shell.setSheetHost(true)
    made.shell.setPerson(ALICE)
    made.shell.start()
    await flush()
    const app = made.shell.attach('app-a')
    const asked = app.requestConsent(WANT)
    await flush()
    made.shell.answerSheet(made.shell.sheet()?.id ?? -1, 'granted')
    expect(await asked).toBe('granted')
    expect(app.availability(WANT).state).toBe('available')
    expect(made.consent.writes.map((write) => write.person)).toEqual([ALICE])
    made.shell.setPerson(BOB)
    await flush()
    expect(app.availability(WANT)).toEqual({ state: 'consent-needed', reach: 'hub-local' })
    made.shell.setPerson(ALICE)
    await flush()
    expect(app.availability(WANT).state).toBe('available')
  })

  it('is unknown, never the defaults, while the settings are unread or their read failed', async () => {
    const made = rig()
    made.settings.failReads(true)
    made.shell.setPerson(ALICE)
    made.shell.start()
    const app = made.shell.attach('app-a')
    expect(app.availability(WANT)).toEqual({ state: 'unknown' })
    await flush()
    expect(app.availability(WANT)).toEqual({ state: 'unknown' })
    expect(made.shell.choice()).toBeNull()
    expect(await app.generate(ASK).result).toEqual({ status: 'error' })
    expect(made.device.runs.total()).toBe(0)
    // The next thing an app does reads again.
    made.settings.failReads(false)
    expect(await app.requestConsent(WANT)).toBe('declined')
    await flush()
    expect(app.availability(WANT).state).toBe('available')
  })

  it('has no one signed in: unknown, and nothing runs', async () => {
    const made = rig()
    made.shell.start()
    const app = made.shell.attach('app-a')
    expect(app.availability(WANT)).toEqual({ state: 'unknown' })
    expect(await app.generate(ASK).result).toEqual({ status: 'error' })
    expect(await app.requestConsent(WANT)).toBe('declined')
  })

  it('keeps the choice of where the assistant works per person', async () => {
    const made = await ready()
    const app = made.shell.attach('app-a')
    expect(await made.shell.saveChoice({ enabled: true, engineChoice: 'device' })).toBe(true)
    expect(made.settings.writes).toEqual([{ person: ALICE, choice: { enabled: true, engineChoice: 'device' } }])
    expect(app.availability({ ...WANT, languages: ['ja'] })).toEqual({ state: 'unavailable', reason: 'language-not-supported' })
    made.shell.setPerson(BOB)
    await flush()
    expect(made.shell.choice()).toEqual({ enabled: true, engineChoice: 'automatic' })
  })
})

describe('the revision', () => {
  it('rises when an engine reports late, and only when an answer may have changed', async () => {
    const native = fakeAppleNative()
    native.answer('translatorStatus', TRANSLATOR_AVAILABLE)
    const made = await appleRig(native)
    const app = made.shell.attach('app-a')
    let told = 0
    made.shell.subscribe(() => {
      told += 1
    })
    const before = made.shell.revision()
    expect(app.availability(WANT)).toEqual({ state: 'unknown' })
    native.of('modelStatus')[0]?.resolve(MODEL_AVAILABLE)
    await flush()
    expect(made.shell.revision()).toBeGreaterThan(before)
    expect(told).toBe(1)
    expect(app.availability(WANT).state).toBe('available')
    // The system says "may have changed" and nothing did.
    const settled = made.shell.revision()
    native.answer('modelStatus', MODEL_AVAILABLE)
    native.emit('onStatusMayHaveChanged', {})
    await flush()
    expect(made.shell.revision()).toBe(settled)
    native.answer('modelStatus', { state: 'setting-off' })
    native.emit('onStatusMayHaveChanged', {})
    await flush()
    expect(made.shell.revision()).toBeGreaterThan(settled)
    expect(app.availability(WANT)).toEqual({ state: 'unavailable', reason: 'system-setting-off' })
  })

  it('rises on a consent, a choice and a person, and stops telling a listener that left', async () => {
    const made = await ready()
    let told = 0
    const leave = made.shell.subscribe(() => {
      told += 1
    })
    const start = made.shell.revision()
    await made.shell.saveChoice({ enabled: false, engineChoice: 'automatic' })
    expect(made.shell.revision()).toBeGreaterThan(start)
    const afterChoice = made.shell.revision()
    made.shell.setPerson(BOB)
    expect(made.shell.revision()).toBeGreaterThan(afterChoice)
    leave()
    const heard = told
    made.device.set({ state: 'unavailable', reason: 'system-setting-off' })
    made.engineChanged()
    expect(told).toBe(heard)
  })

  it('no longer listens to engines it disposed', async () => {
    const native = fakeAppleNative()
    const made = await appleRig(native)
    expect(native.listeners('onStatusMayHaveChanged')).toBe(2)
    made.shell.stop()
    expect(native.listeners('onStatusMayHaveChanged')).toBe(0)
  })
})

describe('a runtime without the native module', () => {
  it('answers not-supported on the web, on Android and on an iOS binary without it, and never throws', async () => {
    const unused = fakeAppleNative()
    for (const [os, native] of [
      ['web', unused],
      ['android', unused],
      ['ios', null],
    ] as const) {
      const made = await appleRig(native, os)
      const app = made.shell.attach('app-a')
      expect(app.availability(WANT)).toEqual({ state: 'unavailable', reason: 'not-supported' })
      expect(app.availability({ task: 'translate', from: 'it', to: 'de' })).toEqual({ state: 'unavailable', reason: 'not-supported' })
      expect(await app.generate(ASK).result).toEqual({ status: 'unavailable', reason: 'not-supported' })
      expect(await app.structured({ ...ASK, schema: { accepts: 'object' } }).result).toEqual({ status: 'unavailable', reason: 'not-supported' })
      expect(await app.stream({ ...ASK, onText: () => undefined }).result).toEqual({ status: 'unavailable', reason: 'not-supported' })
      expect(await app.translate({ texts: ['Hallo'], from: 'de', to: 'it' }).result).toEqual({ status: 'unavailable', reason: 'not-supported' })
      expect(await app.requestConsent(WANT)).toBe('declined')
    }
    // Off iOS the module is never touched.
    expect(unused.calls).toEqual([])
  })

  it('survives a loader that throws', async () => {
    const made = await ready({
      load: () => {
        throw new Error('no engines')
      },
    })
    const app = made.shell.attach('app-a')
    expect(app.availability(WANT)).toEqual({ state: 'unavailable', reason: 'not-supported' })
    expect(await app.generate(ASK).result).toEqual({ status: 'unavailable', reason: 'not-supported' })
  })
})

describe('the consent sheet', () => {
  async function hubOnly(options: RigOptions = {}): Promise<Rig> {
    const made = rig(options)
    made.settings.put(ALICE, { enabled: true, engineChoice: 'hub' })
    made.shell.setSheetHost(true)
    made.shell.setPerson(ALICE)
    made.shell.start()
    await flush()
    return made
  }

  it('is one at a time: a second app joins the open one', async () => {
    const made = await hubOnly()
    const first = made.shell.attach('app-a').requestConsent(WANT)
    const second = made.shell.attach('app-a').requestConsent(WANT)
    await flush()
    const open = made.shell.sheet()
    expect(open).not.toBeNull()
    made.shell.answerSheet(open?.id ?? -1, 'granted')
    expect(await first).toBe('granted')
    expect(await second).toBe('granted')
    expect(made.shell.sheet()).toBeNull()
    expect(made.consent.writes).toHaveLength(1)
  })

  it('is declined when dismissed, when its app is hidden, and when no host can show it', async () => {
    const made = await hubOnly()
    const app = made.shell.attach('app-a')
    const dismissed = app.requestConsent(WANT)
    await flush()
    made.shell.answerSheet(made.shell.sheet()?.id ?? -1, 'declined')
    expect(await dismissed).toBe('declined')

    const hidden = app.requestConsent(WANT)
    await flush()
    expect(made.shell.sheet()).not.toBeNull()
    app.setActive(false)
    expect(await hidden).toBe('declined')
    expect(made.shell.sheet()).toBeNull()
    expect(await app.requestConsent(WANT)).toBe('declined')
    expect(made.shell.sheet()).toBeNull()

    app.setActive(true)
    made.shell.setSheetHost(false)
    expect(await app.requestConsent(WANT)).toBe('declined')
    expect(made.consent.writes).toEqual([])
  })

  it('ignores the answer of a sheet that is no longer the open one', async () => {
    const made = await hubOnly()
    const app = made.shell.attach('app-a')
    const first = app.requestConsent(WANT)
    await flush()
    const stale = made.shell.sheet()?.id ?? -1
    made.shell.answerSheet(stale, 'declined')
    await first
    const second = app.requestConsent(WANT)
    await flush()
    made.shell.answerSheet(stale, 'granted')
    await flush()
    expect(made.shell.sheet()).not.toBeNull()
    made.shell.answerSheet(made.shell.sheet()?.id ?? -1, 'declined')
    expect(await second).toBe('declined')
  })

  it('waits out its own closing sheet before the next one where modals are native, and not on the web', async () => {
    const made = await hubOnly({ nativeModals: true })
    const app = made.shell.attach('app-a')
    const first = app.requestConsent(WANT)
    await flush()
    made.setNow(5_000)
    made.shell.answerSheet(made.shell.sheet()?.id ?? -1, 'declined')
    await first
    made.setNow(5_100)
    const second = app.requestConsent(WANT)
    await flush()
    expect(made.shell.sheet()).toBeNull()
    made.clock.advance(MODAL_DISMISS_SETTLE_MS - 101)
    expect(made.shell.sheet()).toBeNull()
    made.clock.advance(1)
    expect(made.shell.sheet()).not.toBeNull()
    made.shell.answerSheet(made.shell.sheet()?.id ?? -1, 'declined')
    await second

    // A person who left during the wait is never shown the sheet.
    const third = app.requestConsent(WANT)
    await flush()
    made.shell.setPerson(BOB)
    made.clock.advance(MODAL_DISMISS_SETTLE_MS)
    expect(made.shell.sheet()).toBeNull()
    expect(await third).toBe('declined')

    const web = await hubOnly()
    const webApp = web.shell.attach('app-a')
    const one = webApp.requestConsent(WANT)
    await flush()
    web.shell.answerSheet(web.shell.sheet()?.id ?? -1, 'declined')
    await one
    void webApp.requestConsent(WANT)
    await flush()
    expect(web.shell.sheet()).not.toBeNull()
  })

  it('asks nothing for a text that stays on the device', async () => {
    const made = await ready()
    const app = made.shell.attach('app-a')
    expect(app.availability(WANT)).toMatchObject({ state: 'available', reach: 'device' })
    expect(await app.requestConsent(WANT)).toBe('granted')
    expect(made.shell.sheet()).toBeNull()
    expect(made.consent.writes).toEqual([])
  })
})

describe('a shell nothing has started', () => {
  it('reads no store, arms no timer and writes no line for a launch or a change of person', async () => {
    const made = rig()
    made.shell.setSheetHost(true)
    made.shell.setPerson(ALICE)
    made.shell.setPerson(BOB)
    made.shell.setPerson(null)
    made.shell.setPerson(ALICE)
    await flush()
    expect(made.settings.reads()).toBe(0)
    expect(made.consent.reads()).toBe(0)
    expect(made.clock.armed()).toBe(0)
    expect(made.log.lines).toEqual([])
    expect(made.loads()).toBe(0)
    expect(made.shell.choice()).toBeNull()
  })

  it('reads the remembered person once it starts, and only that person', async () => {
    const made = rig()
    made.settings.put(BOB, { enabled: true, engineChoice: 'device' })
    made.shell.setPerson(ALICE)
    made.shell.setPerson(BOB)
    made.shell.start()
    await flush()
    expect(made.settings.reads()).toBe(1)
    expect(made.consent.reads()).toBe(1)
    expect(made.shell.choice()).toEqual({ enabled: true, engineChoice: 'device' })
    expect(made.shell.attach('app-a').availability(WANT)).toMatchObject({ state: 'available', reach: 'device' })
  })

  it('is as quiet again after it stopped, and reads the person of then at the next start', async () => {
    const made = await ready()
    made.shell.stop()
    const before = { settings: made.settings.reads(), consent: made.consent.reads(), armed: made.clock.armed(), lines: made.log.lines.length }
    made.shell.setPerson(BOB)
    await flush()
    expect({ settings: made.settings.reads(), consent: made.consent.reads(), armed: made.clock.armed(), lines: made.log.lines.length }).toEqual(before)
    made.shell.start()
    await flush()
    expect(made.settings.reads()).toBe(before.settings + 1)
    expect(made.shell.choice()).toEqual({ enabled: true, engineChoice: 'automatic' })
  })
})

describe('a consent request overtaken while the stored answer is being read', () => {
  /** A hub-only person whose stored consent does not answer until `release`. */
  async function heldRead(): Promise<Rig> {
    const made = rig()
    made.settings.put(ALICE, { enabled: true, engineChoice: 'hub' })
    made.settings.put(BOB, { enabled: true, engineChoice: 'hub' })
    made.consent.holdReads(true)
    made.shell.setSheetHost(true)
    made.shell.setPerson(ALICE)
    made.shell.start()
    await flush()
    return made
  }

  it('opens no sheet and records nothing, for neither person, when the person changed meanwhile', async () => {
    const made = await heldRead()
    const app = made.shell.attach('app-a')
    const asked = app.requestConsent(WANT)
    await flush()
    expect(made.shell.sheet()).toBeNull()
    made.shell.setPerson(BOB)
    await flush()
    made.consent.holdReads(false)
    made.consent.release()
    await flush()
    // A sheet opened now would be answered by the next person for the previous one.
    expect(made.shell.sheet()).toBeNull()
    expect(await asked).toBe('declined')
    expect(made.consent.writes).toEqual([])
    expect(app.availability(WANT)).toEqual({ state: 'consent-needed', reach: 'hub-local' })
    made.shell.setPerson(ALICE)
    await flush()
    expect(app.availability(WANT)).toEqual({ state: 'consent-needed', reach: 'hub-local' })
  })

  it('opens no sheet and records nothing when the app was hidden meanwhile', async () => {
    const made = await heldRead()
    const app = made.shell.attach('app-a')
    const asked = app.requestConsent(WANT)
    await flush()
    app.setActive(false)
    made.consent.holdReads(false)
    made.consent.release()
    await flush()
    expect(made.shell.sheet()).toBeNull()
    expect(await asked).toBe('declined')
    expect(made.consent.writes).toEqual([])
    app.setActive(true)
    expect(app.availability(WANT)).toEqual({ state: 'consent-needed', reach: 'hub-local' })
  })

  it('declines the open sheet when its host goes away, and records nothing', async () => {
    const made = await heldRead()
    made.consent.holdReads(false)
    made.consent.release()
    await flush()
    const app = made.shell.attach('app-a')
    const asked = app.requestConsent(WANT)
    await flush()
    const open = made.shell.sheet()
    expect(open).not.toBeNull()
    made.shell.setSheetHost(false)
    expect(made.shell.sheet()).toBeNull()
    expect(await asked).toBe('declined')
    // The sheet that went away cannot grant any more.
    made.shell.answerSheet(open?.id ?? -1, 'granted')
    await flush()
    expect(made.consent.writes).toEqual([])
    expect(app.availability(WANT)).toEqual({ state: 'consent-needed', reach: 'hub-local' })
  })
})

describe('what the shell writes down', () => {
  const PROMPT = 'Wo liegt der rote Schluessel'
  const INSTRUCTIONS = 'Antworte knapp und hoeflich'
  const ANSWER = 'Unter der blauen Matte'

  it('never writes a prompt, an instruction, an answer or a translated text', async () => {
    const native = fakeAppleNative()
    native.answer('modelStatus', MODEL_AVAILABLE)
    native.answer('translatorStatus', TRANSLATOR_AVAILABLE)
    const log = fakeAiLog()
    const made = await ready({ load: () => assembleAiEngines<FakeSchema>({ os: 'ios', loadNative: () => native.native, hub: null, log: log.sink }) })
    const app = made.shell.attach('app-a')

    const good = app.generate({ prompt: PROMPT, instructions: INSTRUCTIONS, languages: ['de'] })
    await flush()
    native.of('runModel')[0]?.resolve({ status: 'done', text: ANSWER, truncated: false })
    expect(await good.result).toMatchObject({ status: 'done', text: ANSWER })

    const bad = app.generate({ prompt: PROMPT, languages: ['de'] })
    await flush()
    native.of('runModel')[1]?.reject(new Error(`${PROMPT} ${ANSWER}`))
    expect((await bad.result).status).toBe('error')

    const words = app.translate({ texts: [PROMPT], from: 'de', to: 'it' })
    await flush()
    native.of('translate')[0]?.resolve({ status: 'done', texts: [ANSWER] })
    await words.result
    app.setActive(false)
    made.shell.setPerson(BOB)
    made.shell.stop()

    const written = JSON.stringify([...made.log.lines, ...log.lines])
    expect(made.log.lines.length).toBeGreaterThan(0)
    for (const secret of [PROMPT, INSTRUCTIONS, ANSWER, 'Schluessel', 'Matte', ALICE, BOB]) expect(written).not.toContain(secret)
  })
})

describe('where a run may go is told to the engines, so the hub is asked nothing it is not used for', () => {
  it('is nowhere until the choice of the person is read, then what they chose', async () => {
    const made = rig()
    made.shell.setPerson(ALICE)
    made.shell.start()
    expect(made.used()).toEqual([''])
    await flush()
    expect(made.used()).toEqual(['', 'device+hub'])
    // Told when it changes, not at every refresh.
    made.engineChanged()
    made.shell.attach('app-a').availability(WANT)
    expect(made.used()).toEqual(['', 'device+hub'])
  })

  it('follows the choice: only this device, the hub, and the switch', async () => {
    const made = await ready()
    await made.shell.saveChoice({ enabled: true, engineChoice: 'device' })
    await made.shell.saveChoice({ enabled: true, engineChoice: 'hub' })
    await made.shell.saveChoice({ enabled: false, engineChoice: 'hub' })
    expect(made.used()).toEqual(['', 'device+hub', 'device', 'hub', ''])
  })

  it('is nowhere for a stored choice that keeps the hub out, without the hub ever being named', async () => {
    const made = rig()
    made.settings.put(ALICE, { enabled: true, engineChoice: 'device' })
    made.shell.setPerson(ALICE)
    made.shell.start()
    await flush()
    expect(made.used()).toEqual(['', 'device'])
  })

  it('is nowhere again between two people, and told anew to engines loaded again', async () => {
    const made = await ready()
    made.shell.setPerson('hub-a:bob')
    expect(made.used()).toEqual(['', 'device+hub', ''])
    await flush()
    expect(made.used()).toEqual(['', 'device+hub', '', 'device+hub'])
    made.shell.stop()
    made.shell.start()
    expect(made.used().at(-1)).toBe('device+hub')
    expect(made.used()).toHaveLength(5)
  })
})
