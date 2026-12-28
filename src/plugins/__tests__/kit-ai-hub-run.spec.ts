/**
 * The decisions of planning#1520 with the REAL hub engine under the real runner: device first, never a silent
 * second send, consent before a text leaves, and the person's pick.
 */
import type { AiSchema } from '@dominevo/types'
import { describe, expect, it } from 'vitest'

import type { AiShellSettings } from '../kit-ai-choice.js'
import type { AiDeviceEngineStatus } from '../kit-ai-engine.js'
import { createAiEngineReader } from '../kit-ai-engine.js'
import { createAiRunner, type AiRunner } from '../kit-ai-run.js'
import { createAiEngineSlots } from '../kit-ai-slots.js'
import type { AiChatInput, AiGenerateInput, AiTranslateInput } from '../kit-ai-types.js'
import { NO_CHAT_CONSENT, deviceReady, fakeDeviceEngine, flush, languages, pretend, type FakeDeviceEngine } from './kit-ai-fakes.js'
import { hubAvailable, hubRig, type HubRig } from './kit-ai-hub-fakes.js'

const ASK: AiGenerateInput = { prompt: 'A short question', languages: ['en'] }
const TURN: AiTranslateInput = { texts: ['first', 'second'], from: 'en', to: 'it' }
const AGREED: AiShellSettings = { enabled: true, engineChoice: 'automatic', consent: { loaded: true, granted: ['hub-cloud'] } }
const NOTHING_AGREED: AiShellSettings = { ...AGREED, consent: { loaded: true, granted: [] } }
const NO_DEVICE: AiDeviceEngineStatus = { state: 'unavailable', reason: 'not-supported' }
const DONE_TEXT = { status: 'done', reach: 'hub-local', result: { kind: 'text', text: 'An answer', truncated: false } }

interface Scene {
  readonly runner: AiRunner<AiSchema>
  readonly device: FakeDeviceEngine
  readonly rig: HubRig
}

async function scene(settings: AiShellSettings, device: AiDeviceEngineStatus, hub: unknown = hubAvailable()): Promise<Scene> {
  const rig = hubRig()
  await rig.ready(hub)
  const fake = fakeDeviceEngine('device-model', device)
  const runner = createAiRunner<AiSchema>({
    // The fake's schema type is its own; no schema is read in this file.
    engines: [pretend(fake.engine), rig.engine],
    settings: () => settings,
    chatConsent: NO_CHAT_CONSENT,
    validate: () => true,
    now: () => 1_000,
    log: () => undefined,
    timers: rig.time.timers,
    slots: createAiEngineSlots(),
    reader: createAiEngineReader(),
  })
  return { runner, device: fake, rig }
}

const onDevice = deviceReady({ languages: languages('en', 'it') })

describe('automatic: the device first, and a device run is never sent on to the hub', () => {
  it.each([
    ['refused', { status: 'refused', by: 'model' } as const],
    ['failed', { status: 'error' } as const],
    ['was too long', { status: 'too-long', limits: onDevice.limits } as const],
    ['lost its language', { status: 'unavailable', reason: 'language-not-supported' } as const],
  ])('a generate the device %s ends there', async (_name, outcome) => {
    const s = await scene(AGREED, onDevice)
    const run = s.runner.generate(ASK)
    expect(s.device.runs.generate).toHaveLength(1)
    s.device.runs.generate[0]?.finish(outcome)
    expect((await run.result).status).toBe(outcome.status)
    await flush()
    expect(s.rig.hub.runs()).toBe(0)
  })

  it('a translate the device refused or broke on ends there', async () => {
    const s = await scene(AGREED, onDevice)
    const refused = s.runner.translate(TURN)
    s.device.runs.translate[0]?.finish({ status: 'refused', by: 'model' })
    expect(await refused.result).toEqual({ status: 'refused', by: 'model' })
    const broke = s.runner.translate(TURN)
    s.device.runs.translate[1]?.reject()
    expect((await broke.result).status).toBe('error')
    await flush()
    expect(s.rig.hub.runs()).toBe(0)
  })

  it('goes to the hub only when the device cannot serve at all, and says where the text went', async () => {
    const s = await scene(AGREED, NO_DEVICE)
    const run = s.runner.generate(ASK)
    expect(s.device.runs.total()).toBe(0)
    expect(s.rig.hub.generate).toHaveLength(1)
    s.rig.hub.generate[0]?.answer(DONE_TEXT)
    expect(await run.result).toEqual({ status: 'done', reach: 'hub-local', text: 'An answer', truncated: false })
    const turn = s.runner.translate(TURN)
    s.rig.hub.translate[0]?.answer({ status: 'done', reach: 'hub-local', texts: ['primo', 'secondo'], engine: 'model' })
    expect(await turn.result).toEqual({ status: 'done', reach: 'hub-local', texts: ['primo', 'secondo'], engine: 'model' })
  })
})

describe('a chat, on a hub that says nothing about chat', () => {
  const CHAT: AiChatInput = { turns: [{ role: 'person', text: 'A short question' }], languages: ['en'], onProgress: () => undefined }

  it.each(['automatic', 'hub'] as const)('is not supported there, and nothing is sent (%s)', async (engineChoice) => {
    const s = await scene({ ...AGREED, engineChoice }, NO_DEVICE)
    expect(s.runner.availability({ task: 'chat', languages: ['en'] })).toEqual({ state: 'unavailable', reason: 'not-supported' })
    expect(await s.runner.chat(CHAT).result).toEqual({ status: 'unavailable', reason: 'not-supported' })
    await flush()
    expect(s.rig.hub.runs()).toBe(0)
    // The same hub still generates.
    expect(s.runner.availability({ task: 'generate', languages: ['en'] }).state).toBe('available')
  })
})

describe('the person’s pick', () => {
  it('only this device never reaches the hub, also when the device cannot serve', async () => {
    const s = await scene({ ...AGREED, engineChoice: 'device' }, NO_DEVICE)
    expect((await s.runner.generate(ASK).result).status).toBe('unavailable')
    expect((await s.runner.translate(TURN).result).status).toBe('unavailable')
    expect(s.rig.hub.runs()).toBe(0)
  })

  it('the hub is used although the device is ready', async () => {
    const s = await scene({ ...AGREED, engineChoice: 'hub' }, onDevice)
    s.runner.generate(ASK)
    s.runner.translate(TURN)
    expect(s.device.runs.total()).toBe(0)
    expect(s.rig.hub.generate).toHaveLength(1)
    expect(s.rig.hub.translate).toHaveLength(1)
  })

  it('an app that keeps its text on the device is not sent to the hub the person picked', async () => {
    const s = await scene({ ...AGREED, engineChoice: 'hub' }, NO_DEVICE)
    expect((await s.runner.generate({ ...ASK, reach: 'device-only' }).result).status).toBe('unavailable')
    expect((await s.runner.translate({ ...TURN, reach: 'device-only' }).result).status).toBe('unavailable')
    expect(s.rig.hub.runs()).toBe(0)
  })
})

describe('consent comes before a text leaves', () => {
  it.each(['hub-local', 'hub-cloud'] as const)('without consent for %s nothing is sent, for generate and for translate', async (reach) => {
    const s = await scene(NOTHING_AGREED, NO_DEVICE, hubAvailable(reach))
    expect(s.runner.availability({ task: 'generate', languages: ['en'] })).toEqual({ state: 'consent-needed', reach })
    expect(await s.runner.generate(ASK).result).toEqual({ status: 'consent-needed', reach })
    expect(await s.runner.translate(TURN).result).toEqual({ status: 'consent-needed', reach })
    expect(s.rig.hub.runs()).toBe(0)
  })

  it('consent for the hub’s own model does not cover an online service', async () => {
    const s = await scene({ ...AGREED, consent: { loaded: true, granted: ['hub-local'] } }, NO_DEVICE, hubAvailable('hub-cloud'))
    expect(await s.runner.generate(ASK).result).toEqual({ status: 'consent-needed', reach: 'hub-cloud' })
    expect(s.rig.hub.runs()).toBe(0)
  })

  it('the run tells the hub the reach the person accepted, so a hub that went online since refuses it unrun', async () => {
    const s = await scene({ ...AGREED, consent: { loaded: true, granted: ['hub-local'] } }, NO_DEVICE)
    const run = s.runner.generate(ASK)
    expect(s.rig.hub.generate[0]?.input).toMatchObject({ acceptedReach: 'hub-local' })
    s.rig.hub.generate[0]?.answer({ status: 'consent-needed', reach: 'hub-cloud' })
    expect(await run.result).toEqual({ status: 'consent-needed', reach: 'hub-cloud' })
    // And an answer that claims to be done from further away is not handed over.
    const again = s.runner.generate(ASK)
    s.rig.hub.generate[1]?.answer({ ...DONE_TEXT, reach: 'hub-cloud' })
    expect(await again.result).toEqual({ status: 'error' })
  })

  it('an administrator who refuses an online service leaves no hub engine to send to', async () => {
    const s = await scene(AGREED, NO_DEVICE, { state: 'unavailable', reason: 'hub-not-configured' })
    expect(s.runner.availability({ task: 'generate', languages: ['en'] })).toEqual({ state: 'unavailable', reason: 'hub-not-configured' })
    expect(await s.runner.generate(ASK).result).toEqual({ status: 'unavailable', reason: 'hub-not-configured' })
    expect(await s.runner.translate(TURN).result).toEqual({ status: 'unavailable', reason: 'hub-not-configured' })
    expect(s.rig.hub.runs()).toBe(0)
  })
})

describe('the bounds', () => {
  it('a hub that does not answer the read is not waited on for ever: the app is told unreachable', async () => {
    const s = await scene(AGREED, NO_DEVICE, hubAvailable())
    s.rig.link.set({ client: { name: 'client-c' }, connected: true, person: 'person-a' })
    expect(s.runner.availability({ task: 'generate', languages: ['en'] })).toEqual({ state: 'unknown' })
    for (let step = 0; step < 6; step++) s.rig.pass(10_000)
    expect(s.runner.availability({ task: 'generate', languages: ['en'] })).toEqual({ state: 'unavailable', reason: 'hub-unreachable' })
    expect(s.rig.hub.runs()).toBe(0)
  })

  it('a run the hub never answers is ended by the runner, and the hub is told to stop it', async () => {
    const s = await scene(AGREED, NO_DEVICE)
    const run = s.runner.translate(TURN)
    s.rig.pass(180_000)
    expect((await run.result).status).toBe('error')
    expect(s.rig.hub.cancels).toEqual(['run-1'])
  })

  it('cancelling a run ends it on the hub', async () => {
    const s = await scene(AGREED, NO_DEVICE)
    const run = s.runner.generate(ASK)
    run.cancel()
    expect(await run.result).toEqual({ status: 'cancelled' })
    expect(s.rig.hub.cancels).toEqual(['run-1'])
  })
})
