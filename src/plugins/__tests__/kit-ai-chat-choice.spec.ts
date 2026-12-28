/** Which engine serves a chat, and what a photo in it changes (planning#1563). */
import { describe, expect, it } from 'vitest'
import { chooseAiEngine, type AiChoiceFacts } from '../kit-ai-choice.js'
import { createAiEngineReader, type AiDeviceEngineStatus, type AiEngineSnapshot, type AiHubEngineStatus } from '../kit-ai-engine.js'
import type { AiRequirement } from '../kit-ai-types.js'
import type { AiConsentItem } from '../kit-ai-consent-items.js'
import { CAPABILITIES, EYES, PHOTO_GRANT, TEXT_GRANT, deviceReady, fakeDeviceEngine, fakeHubEngine, hubChat, hubReady, languages } from './kit-ai-fakes.js'

const SEEING = { ...CAPABILITIES, images: EYES }
/** A device engine that says, whatever its status, that it never takes photos. */
const blindDevice = (status: AiDeviceEngineStatus): AiEngineSnapshot => ({ id: 'device-model', place: 'device', tasks: ['generate', 'chat'], status })
/** One that may take them: its ready status says how many. */
const seeingDevice = (status: AiDeviceEngineStatus): AiEngineSnapshot => ({ id: 'device-model', place: 'device', tasks: ['generate', 'chat', 'chat-images'], status })
const hub = (status: AiHubEngineStatus): AiEngineSnapshot => ({ id: 'hub', place: 'hub', tasks: ['generate', 'chat', 'chat-images'], status })
const seeingHub = hub(hubReady('hub-local', { chat: hubChat() }))
/** A hub that chats, by text alone. */
const blindHub = hub(hubReady('hub-local', { chat: hubChat({ images: null }) }))
const AGREED: readonly AiConsentItem[] = [TEXT_GRANT, PHOTO_GRANT]

const TEXT: AiRequirement = { task: 'chat', languages: ['de'] }
const PHOTO: AiRequirement = { ...TEXT, images: true }

const choose = (over: Partial<AiChoiceFacts>) =>
  chooseAiEngine({ enabled: true, engineChoice: 'automatic', consent: { loaded: true, granted: AGREED }, engines: [], requirement: PHOTO, ...over })

describe('who answers a chat', () => {
  it('the device first, for text', () => {
    expect(choose({ requirement: TEXT, engines: [seeingHub, blindDevice(deviceReady())] }).chosen?.id).toBe('device-model')
  })

  it('an engine that does not serve chat is no candidate: a hub alone answers not-supported', () => {
    const engines: readonly AiEngineSnapshot[] = [{ id: 'hub', place: 'hub', tasks: ['generate', 'translate'], status: hubReady() }]
    expect(choose({ requirement: TEXT, engines, engineChoice: 'hub' })).toEqual({ availability: { state: 'unavailable', reason: 'not-supported' }, chosen: null })
  })

  it('reads chat, and whether photos may ever be taken, from the engine itself', () => {
    const tasksOf = (serves: Parameters<typeof fakeDeviceEngine>[2]) =>
      createAiEngineReader().read(fakeDeviceEngine('device-model', deviceReady(), { translator: false, ...serves }).engine).snapshot.tasks
    expect(tasksOf({})).toEqual(['generate'])
    expect(tasksOf({ chat: true })).toEqual(['generate', 'chat'])
    expect(tasksOf({ chat: true, takesImages: true })).toEqual(['generate', 'chat', 'chat-images'])
  })
})

describe('a chat with a photo', () => {
  it('goes to the hub when the device takes no photos, and the hub is the one the person is told about', () => {
    const choice = choose({ engines: [blindDevice(deviceReady()), seeingHub] })
    expect(choice.chosen?.id).toBe('hub')
    expect(choice.availability).toMatchObject({ state: 'available', reach: 'hub-local', capabilities: { images: EYES } })
    expect(choose({ engines: [blindDevice(deviceReady()), seeingHub], consent: { loaded: true, granted: [] } }).availability).toEqual({ state: 'consent-needed', reach: 'hub-local' })
  })

  it('stays on a device that takes photos', () => {
    expect(choose({ engines: [seeingDevice(deviceReady({ capabilities: SEEING })), seeingHub] }).chosen?.id).toBe('device-model')
  })

  it('"only this device", and an app that says device-only, answer images-not-supported', () => {
    const answer = { availability: { state: 'unavailable', reason: 'images-not-supported' }, chosen: null }
    expect(choose({ engineChoice: 'device', engines: [blindDevice(deviceReady()), seeingHub] })).toEqual(answer)
    expect(choose({ requirement: { ...PHOTO, reach: 'device-only' }, engines: [blindDevice(deviceReady()), seeingHub] })).toEqual(answer)
  })

  it('an engine that may take photos and is ready without the ability is passed over too', () => {
    expect(choose({ engines: [seeingDevice(deviceReady()), seeingHub] }).chosen?.id).toBe('hub')
    expect(choose({ engineChoice: 'hub', engines: [blindHub] }).availability).toEqual({ state: 'unavailable', reason: 'images-not-supported' })
  })

  it.each([{ state: 'unknown' }, { state: 'preparing' }] as const)('a device that is $state and never takes photos does not hold it up', (status) => {
    expect(choose({ engines: [blindDevice(status), seeingHub] }).chosen?.id).toBe('hub')
    // The same device is waited for when the chat is only text.
    expect(choose({ requirement: TEXT, engines: [blindDevice({ state: 'unknown' }), seeingHub] }).availability).toEqual({ state: 'unknown' })
  })

  it('an unknown device that did not say so stops the walk: the chat does not go to the hub', () => {
    expect(choose({ engines: [seeingDevice({ state: 'unknown' }), seeingHub] })).toEqual({ availability: { state: 'unknown' }, chosen: null })
  })

  it('names what would help first: the hub that is not reached, then the photos', () => {
    const with_ = (status: AiHubEngineStatus) => choose({ engines: [blindDevice(deviceReady()), hub(status)] }).availability
    expect(with_({ state: 'unavailable', reason: 'hub-unreachable' })).toEqual({ state: 'unavailable', reason: 'hub-unreachable' })
    // "This device has no assistant and the hub has none" would be false here: the device has one.
    expect(with_({ state: 'unavailable', reason: 'hub-not-configured' })).toEqual({ state: 'unavailable', reason: 'images-not-supported' })
  })

  it.each(['system-setting-off', 'device-not-eligible'] as const)('a device that would not run without the photo either says why: %s', (reason) => {
    const engines = [blindDevice({ state: 'unavailable', reason })]
    expect(choose({ engineChoice: 'device', engines }).availability).toEqual({ state: 'unavailable', reason })
    // The same answer as for the text alone: taking the photo out changes nothing.
    expect(choose({ requirement: TEXT, engineChoice: 'device', engines }).availability).toEqual({ state: 'unavailable', reason })
  })

  it('a language the device does not have holds without the photo too', () => {
    const engines = [blindDevice(deviceReady({ languages: languages('it') }))]
    expect(choose({ engineChoice: 'device', engines }).availability).toEqual({ state: 'unavailable', reason: 'language-not-supported' })
    expect(choose({ engineChoice: 'device', engines: [seeingDevice(deviceReady({ languages: languages('it') }))] }).availability).toEqual({ state: 'unavailable', reason: 'language-not-supported' })
  })

  it('a hub that answers without the photo is the news, not a setting that would not make the device see', () => {
    const engines = [blindDevice({ state: 'unavailable', reason: 'system-setting-off' }), blindHub]
    expect(choose({ engines }).availability).toEqual({ state: 'unavailable', reason: 'images-not-supported' })
  })

  it('a device that is getting ready would run without the photo; one that has not answered is not judged', () => {
    expect(choose({ engineChoice: 'device', engines: [blindDevice({ state: 'preparing' })] }).availability).toEqual({ state: 'unavailable', reason: 'images-not-supported' })
    expect(choose({ engineChoice: 'device', engines: [blindDevice({ state: 'unknown' })] })).toEqual({ availability: { state: 'unknown' }, chosen: null })
    // Another engine would run it without the photo already: whatever the device answers, that stays true.
    expect(choose({ engines: [blindDevice({ state: 'unknown' }), blindHub] }).availability).toEqual({ state: 'unavailable', reason: 'images-not-supported' })
  })
})

describe('the image ability of a status', () => {
  const broken = (images: unknown): boolean => {
    const status = { ...hubReady(), capabilities: { ...CAPABILITIES, images } }
    return createAiEngineReader().read({ ...fakeHubEngine(hubReady()).engine, status: () => JSON.parse(JSON.stringify(status)) }).failed
  }
  it('is null or two positive numbers; anything else is a broken status', () => {
    expect([null, EYES].map(broken)).toEqual([false, false])
    expect([undefined, true, {}, { maxPerRun: 0, maxBytes: 10 }, { maxPerRun: 2 }, { maxPerRun: 2, maxBytes: '9' }].map(broken)).toEqual([true, true, true, true, true, true])
  })
})
