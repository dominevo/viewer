import { describe, expect, it } from 'vitest'
import type { AiShellFacts } from '../kit-ai-choice.js'
import type { AiConsentItem } from '../kit-ai-consent-items.js'
import type { AiEngineSnapshot, AiHubChat, AiHubChatModel, AiHubEngineStatus } from '../kit-ai-engine.js'
import { advanceAiRevision, AI_REVISION_START, aiFactsSignature } from '../kit-ai-revision.js'
import { away, yesTo, yesToPhoto } from './kit-ai-chat-pipe-rig.js'
import { CAPABILITIES, EYES, LIMITS, PHOTO_DESTINATION, PHOTO_GRANT, TEXT_DESTINATION, TEXT_GRANT, deviceReady, hubChat, hubReady, languages } from './kit-ai-fakes.js'

const DOWNLOADING: AiEngineSnapshot = { id: 'device-model', place: 'device', tasks: ['generate'], status: { state: 'preparing' } }
const hub = (status: AiHubEngineStatus): AiEngineSnapshot => ({ id: 'hub', place: 'hub', tasks: ['generate', 'translate'], status })
const SILENT_HUB = hub({ state: 'unknown' })

const MODEL: AiHubChatModel = { id: 'm-1', label: 'Small', abilities: ['chat'], features: [], limits: LIMITS, text: TEXT_DESTINATION, images: null }

/** Offers of a chat that differ in one thing each. */
const CHATS: readonly AiHubChat[] = [
  hubChat(),
  hubChat({ images: null }),
  hubChat({ maxTurns: 39 }),
  hubChat({ limits: { ...LIMITS, maxInputChars: 99 } }),
  hubChat({ text: [{ ...TEXT_DESTINATION, destinationId: 'model-x' }] }),
  hubChat({ text: [{ ...TEXT_DESTINATION, reach: 'hub-cloud' }] }),
  hubChat({ text: [{ ...TEXT_DESTINATION, usesYourData: true }] }),
  hubChat({ text: [{ ...TEXT_DESTINATION, owner: 'mine' }] }),
  hubChat({ text: [{ ...TEXT_DESTINATION, resting: true }] }),
  hubChat({ text: [{ ...TEXT_DESTINATION, resting: true, restingUntil: 9 }] }),
  // One more who may answer, and which of the two comes first.
  hubChat({ text: [TEXT_DESTINATION, PHOTO_DESTINATION] }),
  hubChat({ text: [PHOTO_DESTINATION, TEXT_DESTINATION] }),
  // Only what the sheet would show.
  hubChat({ text: [{ ...TEXT_DESTINATION, provider: 'Online' }] }),
  hubChat({ images: { destination: { ...PHOTO_DESTINATION, destinationId: 'model-x' }, ability: EYES, maxTotalBytes: 1500 } }),
  hubChat({ images: { destination: PHOTO_DESTINATION, ability: EYES, maxTotalBytes: 1501 } }),
  hubChat({ takesExt: true }),
  // One model a person may pick, and each thing the list says of it.
  hubChat({ models: [MODEL] }),
  hubChat({ models: [{ ...MODEL, id: 'm-2' }] }),
  hubChat({ models: [{ ...MODEL, label: 'Large' }] }),
  hubChat({ models: [{ ...MODEL, features: ['home-changes'] }] }),
  hubChat({ models: [{ ...MODEL, abilities: ['chat', 'read'] }] }),
  hubChat({ models: [{ ...MODEL, limits: { ...LIMITS, contextTokens: 1 } }] }),
  hubChat({ models: [{ ...MODEL, text: { ...TEXT_DESTINATION, destinationId: 'model-x' } }] }),
  hubChat({ models: [{ ...MODEL, images: { destination: PHOTO_DESTINATION, ability: EYES, maxTotalBytes: 1500 } }] }),
]

const base: AiShellFacts = {
  enabled: true,
  engineChoice: 'automatic',
  consent: { loaded: true, granted: [] },
  engines: [DOWNLOADING, SILENT_HUB],
}
const started = advanceAiRevision(AI_REVISION_START, base)

describe('revision', () => {
  it('rises for the first facts', () => {
    expect(started.revision).toBe(AI_REVISION_START.revision + 1)
  })

  it('does not rise when nothing changed, even with new objects in another order', () => {
    const copy: AiShellFacts = { ...base, consent: { loaded: true, granted: [] }, engines: [{ ...SILENT_HUB }, { ...DOWNLOADING }] }
    expect(advanceAiRevision(started, copy)).toBe(started)
    expect(aiFactsSignature(copy)).toBe(aiFactsSignature(base))
  })

  it('does not rise when a reach that was already covered is agreed again in another order', () => {
    const one = advanceAiRevision(started, { ...base, consent: { loaded: true, granted: ['device', 'hub-local'] } })
    expect(advanceAiRevision(one, { ...base, consent: { loaded: true, granted: ['hub-local', 'device'] } })).toBe(one)
  })

  it('rises with every kind of yes and with where a conversation is; the order of the answers is no change', () => {
    const agreed = (granted: readonly AiConsentItem[]): AiShellFacts => ({ ...base, consent: { loaded: true, granted } })
    const signatures = [
      [],
      [TEXT_GRANT],
      [PHOTO_GRANT],
      [yesTo('a')],
      [yesTo('a', true)],
      [yesToPhoto('p-1', 'a')],
      [yesToPhoto('p-2', 'a')],
      [yesToPhoto('p-1', 'a', 'c-2')],
      [away()],
      [{ kind: 'conversation', conversation: 'c-1', away: false } as const],
    ].map((granted) => aiFactsSignature(agreed(granted)))
    expect(new Set(signatures).size).toBe(signatures.length)
    expect(aiFactsSignature(agreed([yesTo('a'), 'hub-local', TEXT_GRANT]))).toBe(aiFactsSignature(agreed(['hub-local', TEXT_GRANT, yesTo('a')])))
  })

  it.each<readonly [string, AiShellFacts]>([
    ['a download ends', { ...base, engines: [{ id: 'device-model', place: 'device', tasks: ['generate'], status: deviceReady() }, SILENT_HUB] }],
    ['consent is given', { ...base, consent: { loaded: true, granted: ['device'] } }],
    ['the stored consent is not read yet', { ...base, consent: { loaded: false, read: 'pending', granted: [] } }],
    ['the stored consent could not be read', { ...base, consent: { loaded: false, read: 'failed', granted: [] } }],
    ['the hub answers', { ...base, engines: [DOWNLOADING, hub(hubReady())] }],
    ['the hub connection drops', { ...base, engines: [DOWNLOADING, hub({ state: 'unavailable', reason: 'hub-unreachable' })] }],
    ['the feature is switched off', { ...base, enabled: false }],
    ['the engine choice changes', { ...base, engineChoice: 'hub' }],
  ])('rises by one when %s', (_what, next) => {
    expect(advanceAiRevision(started, next).revision).toBe(started.revision + 1)
  })

  it('rises when a read of the stored consent that was going turns out to have failed', () => {
    const pending = advanceAiRevision(started, { ...base, consent: { loaded: false, read: 'pending', granted: [] } })
    const failed = advanceAiRevision(pending, { ...base, consent: { loaded: false, read: 'failed', granted: [] } })
    expect(failed.revision).toBe(pending.revision + 1)
    // An answer of the session, given while the store cannot be read, is a change too.
    expect(advanceAiRevision(failed, { ...base, consent: { loaded: false, read: 'failed', granted: ['device'] } }).revision).toBe(failed.revision + 1)
  })

  it('sees a change inside a ready status: reach, limits, a capability, a language', () => {
    const ready = (status: AiHubEngineStatus): AiShellFacts => ({ ...base, engines: [hub(status)] })
    const at = advanceAiRevision(started, ready(hubReady('hub-local')))
    expect(advanceAiRevision(at, ready(hubReady('hub-local')))).toBe(at)
    const changed: readonly AiHubEngineStatus[] = [
      hubReady('hub-cloud'),
      hubReady('hub-local', { limits: { contextTokens: null, maxInputChars: 9, maxOutputChars: 9, maxBatch: 1 } }),
      hubReady('hub-local', { capabilities: { structured: 'constrained', incremental: true, offline: false, images: null } }),
      hubReady('hub-local', { capabilities: { ...CAPABILITIES, offline: false, images: EYES } }),
      hubReady('hub-local', { capabilities: { ...CAPABILITIES, offline: false, images: { ...EYES, maxPerRun: EYES.maxPerRun + 1 } } }),
      hubReady('hub-local', { capabilities: { ...CAPABILITIES, offline: false, images: { ...EYES, maxBytes: EYES.maxBytes + 1 } } }),
      hubReady('hub-local', { languages: languages('de') }),
      hubReady('hub-local', { languages: [{ tag: 'de', state: 'missing' }] }),
      hubReady('hub-local', { oneRunAtATime: true }),
      ...CHATS.map((chat) => hubReady('hub-local', { chat })),
    ]
    const signatures = changed.map((status) => aiFactsSignature(ready(status)))
    expect(new Set([at.signature, ...signatures]).size).toBe(changed.length + 1)
    for (const status of changed) expect(advanceAiRevision(at, ready(status)).revision).toBe(at.revision + 1)
  })
})
