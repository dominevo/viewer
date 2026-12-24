import { describe, expect, it } from 'vitest'
import { chooseAiEngine, type AiChoiceFacts } from '../kit-ai-choice.js'
import { createAiEngineReader, type AiDeviceEngineStatus, type AiEngine, type AiEngineSnapshot, type AiHubEngineStatus } from '../kit-ai-engine.js'
import { aiLanguageMatches, aiLanguagesVerdict } from '../kit-ai-language.js'
import type { AiRequirement } from '../kit-ai-types.js'
import { CAPABILITIES, LIMITS, deviceReady, fakeDeviceEngine, hubReady, languages, pretend } from './kit-ai-fakes.js'

const model = (status: AiDeviceEngineStatus): AiEngineSnapshot => ({ id: 'device-model', place: 'device', tasks: ['generate'], status })
const translator = (status: AiDeviceEngineStatus): AiEngineSnapshot => ({ id: 'device-translator', place: 'device', tasks: ['translate'], status })
const hub = (status: AiHubEngineStatus): AiEngineSnapshot => ({ id: 'hub', place: 'hub', tasks: ['generate', 'translate'], status })

const GENERATE_DE: AiRequirement = { task: 'generate', languages: ['de-DE'] }

const facts = (over: Partial<AiChoiceFacts>): AiChoiceFacts => ({
  enabled: true,
  engineChoice: 'automatic',
  consent: { loaded: true, granted: ['hub-cloud'] },
  engines: [hub(hubReady()), model(deviceReady())],
  requirement: GENERATE_DE,
  ...over,
})

describe('language matching', () => {
  it('matches on the primary subtag, in both directions', () => {
    expect(aiLanguageMatches('de-DE', 'de')).toBe(true)
    expect(aiLanguageMatches('de', 'de-AT')).toBe(true)
    expect(aiLanguageMatches('de_CH', 'DE')).toBe(true)
    expect(aiLanguageMatches('de', 'nl')).toBe(false)
  })

  it('keeps the two written forms of Chinese apart', () => {
    expect(aiLanguageMatches('zh-Hans', 'zh-Hant')).toBe(false)
    expect(aiLanguageMatches('zh-Hant-HK', 'zh-Hant')).toBe(true)
    expect(aiLanguageMatches('zh-TW', 'zh-Hant')).toBe(true)
    expect(aiLanguageMatches('zh-TW', 'zh-Hans')).toBe(false)
    expect(aiLanguageMatches('zh-CN', 'zh-Hans')).toBe(true)
    expect(aiLanguageMatches('zh', 'zh-Hans')).toBe(true)
    expect(aiLanguageMatches('zh', 'zh-Hant')).toBe(false)
  })

  it('matches nothing that is not a tag', () => {
    expect(aiLanguageMatches('', 'de')).toBe(false)
    expect(aiLanguageMatches('a whole sentence', 'a whole sentence')).toBe(false)
  })

  it('answers the verdict of the worst language, from the best entry of each', () => {
    const offered = [
      { tag: 'de-DE', state: 'missing' as const },
      { tag: 'de-AT', state: 'ready' as const },
      { tag: 'it', state: 'preparing' as const },
      { tag: 'fr', state: 'missing' as const },
    ]
    expect(aiLanguagesVerdict(['de'], offered)).toBe('ready')
    expect(aiLanguagesVerdict(['de', 'it'], offered)).toBe('preparing')
    expect(aiLanguagesVerdict(['de', 'it', 'fr'], offered)).toBe('missing')
    expect(aiLanguagesVerdict(['de', 'pl', 'fr'], offered)).toBe('not-supported')
    expect(aiLanguagesVerdict([], offered)).toBe('ready')
  })
})

describe('engine choice: the person and the app', () => {
  it('automatic takes the device first, whatever the order the engines are listed in', () => {
    const choice = chooseAiEngine(facts({}))
    expect(choice.chosen?.id).toBe('device-model')
    expect(choice.availability).toEqual({ state: 'available', reach: 'device', limits: LIMITS, capabilities: CAPABILITIES })
  })

  it('automatic takes the hub when the device cannot serve', () => {
    const choice = chooseAiEngine(facts({ engines: [model({ state: 'unavailable', reason: 'device-not-eligible' }), hub(hubReady('hub-cloud'))] }))
    expect(choice.chosen?.id).toBe('hub')
    expect(choice.availability).toMatchObject({ state: 'available', reach: 'hub-cloud' })
  })

  it('"only this device" never takes the hub, and says why the device cannot', () => {
    const choice = chooseAiEngine(facts({ engineChoice: 'device', engines: [model({ state: 'unavailable', reason: 'system-setting-off' }), hub(hubReady())] }))
    expect(choice.chosen).toBeNull()
    expect(choice.availability).toEqual({ state: 'unavailable', reason: 'system-setting-off' })
  })

  it('"hub" never takes the device', () => {
    const ready = chooseAiEngine(facts({ engineChoice: 'hub' }))
    expect(ready.chosen?.id).toBe('hub')
    const down = chooseAiEngine(facts({ engineChoice: 'hub', engines: [model(deviceReady()), hub({ state: 'unavailable', reason: 'hub-unreachable' })] }))
    expect(down.availability).toEqual({ state: 'unavailable', reason: 'hub-unreachable' })
  })

  it('an app that says device-only never gets the hub', () => {
    const requirement: AiRequirement = { ...GENERATE_DE, reach: 'device-only' }
    const choice = chooseAiEngine(facts({ requirement, engines: [model({ state: 'unavailable', reason: 'device-not-eligible' }), hub(hubReady())] }))
    expect(choice.availability).toEqual({ state: 'unavailable', reason: 'device-not-eligible' })
  })

  it('answers excluded-by-choice when the person picked the hub and the app allows the device only', () => {
    const requirement: AiRequirement = { ...GENERATE_DE, reach: 'device-only' }
    expect(chooseAiEngine(facts({ engineChoice: 'hub', requirement })).availability).toEqual({ state: 'unavailable', reason: 'excluded-by-choice' })
  })

  it('answers switched-off before anything else', () => {
    const requirement: AiRequirement = { ...GENERATE_DE, reach: 'device-only' }
    const choice = chooseAiEngine(facts({ enabled: false, engineChoice: 'hub', requirement, consent: { loaded: false, read: 'pending', granted: [] } }))
    expect(choice).toEqual({ availability: { state: 'unavailable', reason: 'switched-off' }, chosen: null })
  })

  it('answers not-supported when no engine serves the task where it is allowed', () => {
    const requirement: AiRequirement = { task: 'translate', from: 'it', to: 'de' }
    expect(chooseAiEngine(facts({ engineChoice: 'device', requirement })).availability).toEqual({ state: 'unavailable', reason: 'not-supported' })
    expect(chooseAiEngine(facts({ engines: [] })).availability).toEqual({ state: 'unavailable', reason: 'not-supported' })
  })

  it('serves translate from the translation engine, not from the device model', () => {
    const requirement: AiRequirement = { task: 'translate', from: 'it-IT', to: 'de-DE' }
    const engines = [model(deviceReady()), translator(deviceReady({ languages: languages('it', 'de') })), hub(hubReady())]
    expect(chooseAiEngine(facts({ requirement, engines })).chosen?.id).toBe('device-translator')
  })
})

describe('engine choice: consent', () => {
  it('fixes the engine and asks when its reach is not agreed', () => {
    const choice = chooseAiEngine(facts({ engineChoice: 'hub', consent: { loaded: true, granted: [] } }))
    expect(choice.availability).toEqual({ state: 'consent-needed', reach: 'hub-local' })
    expect(choice.chosen?.id).toBe('hub')
  })

  it('never asks for a text that stays on the device, whatever was agreed and whether or not it was read', () => {
    const states = [
      { loaded: true, granted: [] },
      { loaded: false, read: 'pending', granted: [] },
      { loaded: false, read: 'failed', granted: [] },
    ] as const
    for (const consent of states) {
      const choice = chooseAiEngine(facts({ consent }))
      expect(choice.availability).toMatchObject({ state: 'available', reach: 'device' })
      expect(choice.chosen?.id).toBe('device-model')
    }
  })

  it('asks again when the hub reaches further than what was agreed', () => {
    const engines = [model({ state: 'unavailable', reason: 'device-not-eligible' }), hub(hubReady('hub-cloud'))]
    const choice = chooseAiEngine(facts({ engines, consent: { loaded: true, granted: ['hub-local'] } }))
    expect(choice.availability).toEqual({ state: 'consent-needed', reach: 'hub-cloud' })
  })

  it('is unknown while the stored consent has not been read', () => {
    for (const read of ['pending', 'failed'] as const) {
      const choice = chooseAiEngine(facts({ engineChoice: 'hub', consent: { loaded: false, read, granted: [] } }))
      expect(choice.availability).toEqual({ state: 'unknown' })
      // The engine is fixed all the same: the tap that asks needs its reach.
      expect(choice.chosen).toMatchObject({ id: 'hub', reach: 'hub-local' })
    }
  })

  it('what the session agreed to holds while the store is unread; a wider reach is unknown, never consent-needed', () => {
    for (const read of ['pending', 'failed'] as const) {
      const consent = { loaded: false, read, granted: ['hub-local'] } as const
      expect(chooseAiEngine(facts({ consent, engineChoice: 'hub' })).availability).toMatchObject({ state: 'available', reach: 'hub-local' })
      const engines = [model({ state: 'unavailable', reason: 'device-not-eligible' }), hub(hubReady('hub-cloud'))]
      const wider = chooseAiEngine(facts({ consent, engines, engineChoice: 'hub' }))
      expect(wider.availability).toEqual({ state: 'unknown' })
      expect(wider.chosen).toMatchObject({ id: 'hub', reach: 'hub-cloud' })
    }
  })
})

describe('engine choice: languages', () => {
  it('a device engine that declares no languages does not serve the request, and the hub takes it', () => {
    const engines = [model(deviceReady({ languages: null })), hub(hubReady())]
    expect(chooseAiEngine(facts({ engines })).chosen?.id).toBe('hub')
    expect(chooseAiEngine(facts({ engines, engineChoice: 'device' })).availability).toEqual({ state: 'unavailable', reason: 'language-not-supported' })
  })

  it('a hub that declares no languages is not restricted; one that declares them is matched', () => {
    const only = (status: AiHubEngineStatus) => chooseAiEngine(facts({ engineChoice: 'hub', engines: [hub(status)] })).availability
    expect(only(hubReady('hub-local', { languages: null })).state).toBe('available')
    expect(only(hubReady('hub-local', { languages: languages('de') })).state).toBe('available')
    expect(only(hubReady('hub-local', { languages: languages('it', 'en') }))).toEqual({ state: 'unavailable', reason: 'language-not-supported' })
  })

  it('needs every language of a generate request, and both of a translate', () => {
    const engines = [model(deviceReady({ languages: languages('de', 'en') }))]
    const both: AiRequirement = { task: 'generate', languages: ['de', 'it'] }
    expect(chooseAiEngine(facts({ engines, requirement: both })).availability).toEqual({ state: 'unavailable', reason: 'language-not-supported' })
    const pair: AiRequirement = { task: 'translate', from: 'it', to: 'de' }
    const translators = [translator(deviceReady({ languages: languages('de', 'en') }))]
    expect(chooseAiEngine(facts({ engines: translators, requirement: pair })).availability).toEqual({ state: 'unavailable', reason: 'language-not-supported' })
  })

  it('tells a language that is not downloaded from one that is downloading', () => {
    const withState = (state: 'missing' | 'preparing') => chooseAiEngine(facts({ engines: [model(deviceReady({ languages: [{ tag: 'de', state }] }))] })).availability
    expect(withState('missing')).toEqual({ state: 'unavailable', reason: 'language-missing' })
    expect(withState('preparing')).toEqual({ state: 'preparing', reach: 'device' })
  })

  it('answers the reach of the hub, not the device, when it is a hub language that is being prepared', () => {
    const preparing = (reach: 'hub-local' | 'hub-cloud') => hub(hubReady(reach, { languages: [{ tag: 'de', state: 'preparing' }] }))
    const notEligible = model({ state: 'unavailable', reason: 'device-not-eligible' })
    expect(chooseAiEngine(facts({ engines: [notEligible, preparing('hub-local')] })).availability).toEqual({ state: 'preparing', reach: 'hub-local' })
    expect(chooseAiEngine(facts({ engineChoice: 'hub', engines: [preparing('hub-cloud')] })).availability).toEqual({ state: 'preparing', reach: 'hub-cloud' })
    // Device first: when both are being made ready, the device's is the one the person waits for.
    expect(chooseAiEngine(facts({ engines: [model({ state: 'preparing' }), preparing('hub-local')] })).availability).toEqual({ state: 'preparing', reach: 'device' })
  })

  it('does not hand a Traditional Chinese request to an engine that declares Simplified', () => {
    const engines = [model(deviceReady({ languages: languages('zh-Hans') }))]
    const requirement: AiRequirement = { task: 'generate', languages: ['zh-Hant'] }
    expect(chooseAiEngine(facts({ engines, requirement })).availability).toEqual({ state: 'unavailable', reason: 'language-not-supported' })
  })
})

describe('engine choice: not ready and not known', () => {
  it('an engine that has not answered is unknown, never unavailable', () => {
    expect(chooseAiEngine(facts({ engines: [model({ state: 'unknown' })] })).availability).toEqual({ state: 'unknown' })
    const hubSilent = [model({ state: 'unavailable', reason: 'device-not-eligible' }), hub({ state: 'unknown' })]
    expect(chooseAiEngine(facts({ engines: hubSilent })).availability).toEqual({ state: 'unknown' })
  })

  it('reads an engine that never gave a status, and whose status throws or is not one, as not-supported: it does not hide the hub', () => {
    const reader = createAiEngineReader()
    const device = fakeDeviceEngine('device-model', deviceReady(), { translator: false })
    device.breakStatus(true)
    const broken = reader.read(device.engine)
    expect(broken).toEqual({ failed: true, snapshot: { id: 'device-model', place: 'device', tasks: ['generate'], status: { state: 'unavailable', reason: 'not-supported' } } })
    expect(chooseAiEngine(facts({ engines: [broken.snapshot, hub(hubReady())] })).chosen?.id).toBe('hub')
    device.breakStatus(false)
    for (const nonsense of [null, 'ready', { state: 'ready' }, { state: 'ready', reach: 'hub-local' }, { state: 'unavailable', reason: 'because' }, { ...deviceReady(), languages: [{ tag: 5 }] }]) {
      device.set(pretend(nonsense))
      expect(reader.read(device.engine)).toMatchObject({ failed: true, snapshot: { status: { state: 'unavailable', reason: 'not-supported' } } })
    }
    device.set({ state: 'unknown' })
    expect(reader.read(device.engine)).toMatchObject({ failed: false, snapshot: { status: { state: 'unknown' } } })
  })

  it('reads an engine that HAS given a status as unknown when a read fails, so the hub is not taken, and takes its next good status', () => {
    const reader = createAiEngineReader()
    const device = fakeDeviceEngine('device-model', deviceReady(), { translator: false })
    expect(reader.read(device.engine)).toMatchObject({ failed: false, snapshot: { status: { state: 'ready' } } })
    device.breakStatus(true)
    const broken = reader.read(device.engine)
    expect(broken).toEqual({ failed: true, snapshot: { id: 'device-model', place: 'device', tasks: ['generate'], status: { state: 'unknown' } } })
    expect(chooseAiEngine(facts({ engines: [broken.snapshot, hub(hubReady())] }))).toEqual({ availability: { state: 'unknown' }, chosen: null })
    device.breakStatus(false)
    device.set(pretend({ state: 'ready', reach: 'device' }))
    expect(reader.read(device.engine)).toMatchObject({ failed: true, snapshot: { status: { state: 'unknown' } } })
    device.set(deviceReady())
    expect(reader.read(device.engine)).toMatchObject({ failed: false, snapshot: { status: { state: 'ready' } } })
    // What another reader saw is not this one's: one reader serves the whole shell.
    device.breakStatus(true)
    expect(createAiEngineReader().read(device.engine).snapshot.status).toEqual({ state: 'unavailable', reason: 'not-supported' })
  })

  it.each([0, -1, 0.5])('does not take a status whose output limit is %s for a ready one', (maxOutputChars) => {
    const reader = createAiEngineReader()
    const device = fakeDeviceEngine('device-model', deviceReady({ limits: { ...LIMITS, maxOutputChars } }), { translator: false })
    expect(reader.read(device.engine)).toMatchObject({ failed: true, snapshot: { status: { state: 'unavailable', reason: 'not-supported' } } })
    device.set(deviceReady({ limits: { ...LIMITS, maxOutputChars: 1 } }))
    expect(reader.read(device.engine).failed).toBe(false)
  })

  it('does not take the hub while the device has not answered: device first', () => {
    const choice = chooseAiEngine(facts({ engines: [model({ state: 'unknown' }), hub(hubReady())] }))
    expect(choice).toEqual({ availability: { state: 'unknown' }, chosen: null })
  })

  it('takes the hub while the device model is still downloading, and says preparing when there is no hub', () => {
    const preparing = model({ state: 'preparing' })
    expect(chooseAiEngine(facts({ engines: [preparing, hub(hubReady())] })).chosen?.id).toBe('hub')
    const noHub = [preparing, hub({ state: 'unavailable', reason: 'hub-not-configured' })]
    expect(chooseAiEngine(facts({ engines: noHub })).availability).toEqual({ state: 'preparing', reach: 'device' })
  })

  it('when nothing serves, gives the reason with the nearest next step', () => {
    const reasonOf = (device: AiDeviceEngineStatus, hubStatus: AiHubEngineStatus) => chooseAiEngine(facts({ engines: [model(device), hub(hubStatus)] })).availability
    const notEligible: AiDeviceEngineStatus = { state: 'unavailable', reason: 'device-not-eligible' }
    expect(reasonOf(notEligible, { state: 'unavailable', reason: 'hub-not-permitted' })).toEqual({ state: 'unavailable', reason: 'hub-not-permitted' })
    expect(reasonOf(notEligible, { state: 'unavailable', reason: 'not-supported' })).toEqual({ state: 'unavailable', reason: 'device-not-eligible' })
    expect(reasonOf({ state: 'unavailable', reason: 'system-setting-off' }, { state: 'unavailable', reason: 'hub-not-configured' })).toEqual({
      state: 'unavailable',
      reason: 'system-setting-off',
    })
  })
})

describe('a hub that was not asked', () => {
  it('is excluded by the choice for a run that names it, and never the unknown that stops the walk', () => {
    const asked = chooseAiEngine(facts({ engines: [hub({ state: 'not-in-use' })], engineChoice: 'hub' }))
    expect(asked.availability).toEqual({ state: 'unavailable', reason: 'excluded-by-choice' })
    // A reason another engine has is the one shown.
    const both = chooseAiEngine(facts({ engines: [model({ state: 'unavailable', reason: 'device-not-eligible' }), hub({ state: 'not-in-use' })] }))
    expect(both.availability).toEqual({ state: 'unavailable', reason: 'device-not-eligible' })
    const reader = createAiEngineReader()
    const device = fakeDeviceEngine('device-model', deviceReady(), { translator: false })
    const asHub: AiEngine<unknown> = { id: 'hub', place: 'hub', model: null, translator: null, chat: null, status: () => ({ state: 'not-in-use' }) }
    device.set(pretend({ state: 'not-in-use' }))
    expect(reader.read(asHub)).toMatchObject({ failed: false, snapshot: { status: { state: 'not-in-use' } } })
    // Only the hub has this state.
    expect(reader.read(device.engine)).toMatchObject({ failed: true, snapshot: { status: { state: 'unavailable', reason: 'not-supported' } } })
  })
})
