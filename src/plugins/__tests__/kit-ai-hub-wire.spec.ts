/** The hub's answers and refusals, read into the contract's words (planning#1520). */
import { describe, expect, it } from 'vitest'

import {
  hubFailureOfError,
  hubOutcomeIsNews,
  hubReachCovered,
  hubStatusOfError,
  hubTextOutcome,
  hubTranslateOutcome,
  hubTranslationsInPlace,
  hubValueOutcome,
  isHubLanguageTag,
  isHubUnanswered,
  parseHubAvailability,
} from '../kit-ai-hub-wire.js'
import { TRPCClientError } from '@trpc/client'

import { BROKEN, SOCKET_CLOSED, UNREADABLE_ANSWER, FORBIDDEN, HUB_LIMITS, NO_PROCEDURE, NO_PROVIDER, hubAvailable } from './kit-ai-hub-fakes.js'

const OWN = { contextTokens: null, maxInputChars: 7, maxOutputChars: 7, maxBatch: 1 }

describe('the hub availability answer', () => {
  it('reads a hub with a model, and never believes it streams or works offline', () => {
    const claimed = { state: 'available', reach: 'hub-cloud', limits: HUB_LIMITS, capabilities: { structured: 'constrained', incremental: true, offline: true }, languages: ['en', 'it'] }
    expect(parseHubAvailability(claimed)).toEqual({
      state: 'ready',
      reach: 'hub-cloud',
      limits: HUB_LIMITS,
      capabilities: { structured: 'constrained', incremental: false, offline: false, images: null },
      languages: [
        { tag: 'en', state: 'ready' },
        { tag: 'it', state: 'ready' },
      ],
      oneRunAtATime: false,
      chat: null,
    })
    expect(parseHubAvailability(hubAvailable())).toMatchObject({ state: 'ready', reach: 'hub-local', languages: null })
  })

  it('reads the two refusals of the hub and its unknown', () => {
    expect(parseHubAvailability({ state: 'unavailable', reason: 'hub-not-configured' })).toEqual({ state: 'unavailable', reason: 'hub-not-configured' })
    expect(parseHubAvailability({ state: 'unavailable', reason: 'hub-not-permitted' })).toEqual({ state: 'unavailable', reason: 'hub-not-permitted' })
    expect(parseHubAvailability({ state: 'unknown' })).toEqual({ state: 'unknown' })
  })

  it.each([
    ['nothing', null],
    ['a word that is not the hub’s', { state: 'ready' }],
    ['a reason that is the shell’s to say', { state: 'unavailable', reason: 'not-supported' }],
    ['a reach of the device', { state: 'available', reach: 'device', limits: HUB_LIMITS, capabilities: { structured: 'validated' }, languages: null }],
    ['no limits', { state: 'available', reach: 'hub-local', capabilities: { structured: 'validated' }, languages: null }],
    ['an answer that may hold no character', { state: 'available', reach: 'hub-local', limits: { ...HUB_LIMITS, maxOutputChars: 0 }, capabilities: { structured: 'validated' }, languages: null }],
    ['a structured word it does not know', { state: 'available', reach: 'hub-local', limits: HUB_LIMITS, capabilities: { structured: 'maybe' }, languages: null }],
    ['languages that are not tags', { state: 'available', reach: 'hub-local', limits: HUB_LIMITS, capabilities: { structured: 'validated' }, languages: ['en', 4] }],
    ['languages left out', { state: 'available', reach: 'hub-local', limits: HUB_LIMITS, capabilities: { structured: 'validated' } }],
  ])('is a failed read, never "not configured", for %s', (_name, value) => {
    expect(parseHubAvailability(value)).toBeNull()
  })
})

describe('a call the hub rejected', () => {
  it('a hub without the capability is not supported, in both forms it takes', () => {
    for (const error of [NO_PROCEDURE, NO_PROVIDER, { shape: { data: { code: 'PRECONDITION_FAILED', capRouteReason: 'cap-unknown' } } }]) {
      expect(hubStatusOfError(error)).toEqual({ state: 'unavailable', reason: 'not-supported' })
      expect(hubFailureOfError(error, true)).toEqual({ status: 'unavailable', reason: 'not-supported' })
    }
  })

  it('a refusal by role is not permitted', () => {
    expect(hubStatusOfError(FORBIDDEN)).toEqual({ state: 'unavailable', reason: 'hub-not-permitted' })
    expect(hubFailureOfError(FORBIDDEN, true)).toEqual({ status: 'unavailable', reason: 'hub-not-permitted' })
  })

  it('anything else is a failed read, an error while connected and unreachable once the connection is gone', () => {
    const offline = { data: { code: 'PRECONDITION_FAILED', capRouteReason: 'node-offline' } }
    for (const error of [BROKEN, offline, new Error('socket closed'), undefined]) {
      expect(hubStatusOfError(error)).toBeNull()
      expect(hubFailureOfError(error, true)).toEqual({ status: 'error' })
      expect(hubFailureOfError(error, false)).toEqual({ status: 'unavailable', reason: 'hub-unreachable' })
    }
  })
})

describe('a call the transport failed', () => {
  it('has no answer of the hub in it and is unreachable, whatever the link says at that instant', () => {
    expect(isHubUnanswered(SOCKET_CLOSED)).toBe(true)
    expect(hubFailureOfError(SOCKET_CLOSED, true)).toEqual({ status: 'unavailable', reason: 'hub-unreachable' })
    expect(hubFailureOfError(SOCKET_CLOSED, false)).toEqual({ status: 'unavailable', reason: 'hub-unreachable' })
  })

  it('is every way the transport says its socket went: the close event, the error event, and its own closed error', () => {
    class TRPCWebSocketClosedError extends Error {
      override name = 'TRPCWebSocketClosedError'
    }
    for (const cause of [{ type: 'close' }, { type: 'error' }, new TRPCWebSocketClosedError('WebSocket closed'), new TRPCWebSocketClosedError('Closed before connection was established')]) {
      expect(isHubUnanswered(TRPCClientError.from(cause))).toBe(true)
    }
  })

  it('is not an error the hub answered, nor one made on this side', () => {
    const coded = { name: 'TRPCClientError', cause: { type: 'close' }, shape: { data: { code: 'BAD_REQUEST' } } }
    for (const error of [BROKEN, FORBIDDEN, NO_PROCEDURE, coded, new Error('aiAssist is not available'), { type: 'close' }, null]) {
      expect(isHubUnanswered(error)).toBe(false)
    }
  })

  it('an answer this side could not read has no code either, and is an error, not a hub out of reach', () => {
    for (const error of [UNREADABLE_ANSWER, TRPCClientError.from(new TypeError('cannot serialise')), TRPCClientError.from(Object.assign(new Error('x'), { type: 'close' }))]) {
      expect(isHubUnanswered(error)).toBe(false)
      expect(hubFailureOfError(error, true)).toEqual({ status: 'error' })
    }
  })
})

describe('what the hub reads as a language', () => {
  it('takes the tags the hub takes and no other', () => {
    for (const tag of ['en', 'it', 'pt-BR', 'zh-Hant-TW', 'fil', 'es-419']) expect(isHubLanguageTag(tag)).toBe(true)
    for (const tag of ['', 'e', 'english', 'en_US', 'en-', 'en-u', ' en', `en-${'abcdefgh-'.repeat(4)}x`, 7, null]) expect(isHubLanguageTag(tag)).toBe(false)
  })
})

describe('translations back at the places of the texts asked', () => {
  it('keeps an empty text empty and the others in their order', () => {
    expect(hubTranslationsInPlace(['', 'a', '', 'b', ''], ['uno', 'due'])).toEqual(['', 'uno', '', 'due', ''])
    expect(hubTranslationsInPlace(['a', 'b'], ['uno', 'due'])).toEqual(['uno', 'due'])
    expect(hubTranslationsInPlace([], [])).toEqual([])
  })
})

describe('a run the hub answered', () => {
  const text = { status: 'done', reach: 'hub-local', result: { kind: 'text', text: 'An answer', truncated: true } }
  const value = { status: 'done', reach: 'hub-local', result: { kind: 'value', value: { title: 'An answer' } } }
  const texts = { status: 'done', reach: 'hub-local', texts: ['uno', 'due'], engine: 'model' }

  it('hands over the text, the value and the translations', () => {
    expect(hubTextOutcome(text, 'hub-local', OWN)).toEqual({ status: 'done', value: { text: 'An answer', truncated: true } })
    expect(hubValueOutcome(value, 'hub-local', OWN)).toEqual({ status: 'done', value: { value: { title: 'An answer' } } })
    expect(hubTranslateOutcome(texts, 'hub-local', OWN, 2)).toEqual({ status: 'done', value: { texts: ['uno', 'due'], engine: 'model' } })
  })

  it('cloud covers local, local does not cover cloud', () => {
    expect(hubReachCovered('hub-cloud', 'hub-local')).toBe(true)
    expect(hubReachCovered('hub-cloud', 'hub-cloud')).toBe(true)
    expect(hubReachCovered('hub-local', 'hub-local')).toBe(true)
    expect(hubReachCovered('hub-local', 'hub-cloud')).toBe(false)
  })

  it('an answer that went further than the person accepted is an error, not a result', () => {
    const cloud = { ...text, reach: 'hub-cloud' }
    expect(hubTextOutcome(cloud, 'hub-local', OWN)).toEqual({ status: 'error' })
    expect(hubTextOutcome(cloud, 'hub-cloud', OWN).status).toBe('done')
    expect(hubValueOutcome({ ...value, reach: 'hub-cloud' }, 'hub-local', OWN)).toEqual({ status: 'error' })
    expect(hubTranslateOutcome({ ...texts, reach: 'hub-cloud' }, 'hub-local', OWN, 2)).toEqual({ status: 'error' })
    expect(hubTextOutcome({ ...text, reach: 'device' }, 'hub-cloud', OWN)).toEqual({ status: 'error' })
  })

  it('a result of the wrong kind, or not whole, is an error', () => {
    expect(hubTextOutcome(value, 'hub-local', OWN)).toEqual({ status: 'error' })
    expect(hubValueOutcome(text, 'hub-local', OWN)).toEqual({ status: 'error' })
    expect(hubValueOutcome({ ...value, result: { kind: 'value', value: 'a word' } }, 'hub-local', OWN)).toEqual({ status: 'error' })
    expect(hubTextOutcome({ ...text, result: { kind: 'text', text: 'An answer' } }, 'hub-local', OWN)).toEqual({ status: 'error' })
    expect(hubTranslateOutcome(texts, 'hub-local', OWN, 3)).toEqual({ status: 'error' })
    expect(hubTranslateOutcome({ ...texts, texts: ['uno', 2] }, 'hub-local', OWN, 2)).toEqual({ status: 'error' })
    expect(hubTranslateOutcome({ ...texts, engine: 'system' }, 'hub-local', OWN, 2)).toEqual({ status: 'error' })
  })

  it.each([
    [{ status: 'cancelled' }, { status: 'cancelled' }],
    [{ status: 'busy' }, { status: 'busy' }],
    [{ status: 'error' }, { status: 'error' }],
    [{ status: 'invalid-output' }, { status: 'invalid-output' }],
    [{ status: 'refused', by: 'model' }, { status: 'refused', by: 'model' }],
    [{ status: 'too-long', limits: HUB_LIMITS }, { status: 'too-long', limits: HUB_LIMITS }],
    [{ status: 'too-long' }, { status: 'too-long', limits: OWN }],
    [{ status: 'limit-reached', retryAfterMs: 2000 }, { status: 'limit-reached', retryAfterMs: 2000 }],
    [{ status: 'limit-reached', retryAfterMs: null }, { status: 'limit-reached', retryAfterMs: null }],
    [{ status: 'consent-needed', reach: 'hub-cloud' }, { status: 'consent-needed', reach: 'hub-cloud' }],
    [{ status: 'unavailable', reason: 'hub-not-configured' }, { status: 'unavailable', reason: 'hub-not-configured' }],
    [{ status: 'unavailable', reason: 'hub-not-permitted' }, { status: 'unavailable', reason: 'hub-not-permitted' }],
    [{ status: 'unavailable', reason: 'language-not-supported' }, { status: 'unavailable', reason: 'language-not-supported' }],
    // Words that are not the hub's to say.
    [{ status: 'unavailable', reason: 'system-setting-off' }, { status: 'error' }],
    [{ status: 'unavailable', reason: 'made up' }, { status: 'error' }],
    [{ status: 'consent-needed', reach: 'device' }, { status: 'error' }],
    [{ status: 'refused', by: 'someone' }, { status: 'error' }],
    [{ status: 'finished' }, { status: 'error' }],
    [null, { status: 'error' }],
  ])('maps %j onto the contract, the same for every verb', (answer, outcome) => {
    expect(hubTextOutcome(answer, 'hub-cloud', OWN)).toEqual(outcome)
    expect(hubValueOutcome(answer, 'hub-cloud', OWN)).toEqual(outcome)
    expect(hubTranslateOutcome(answer, 'hub-cloud', OWN, 1)).toEqual(outcome)
  })

  it('copies no free text of the hub into a failure', () => {
    const noisy = { status: 'error', message: 'A short question could not be answered', detail: 'A short question' }
    expect(JSON.stringify(hubTextOutcome(noisy, 'hub-local', OWN))).toBe('{"status":"error"}')
  })

  it('only a consent or an unavailable answer says the hub moved', () => {
    expect(hubOutcomeIsNews({ status: 'consent-needed', reach: 'hub-cloud' })).toBe(true)
    expect(hubOutcomeIsNews({ status: 'unavailable', reason: 'hub-not-configured' })).toBe(true)
    expect(hubOutcomeIsNews({ status: 'error' })).toBe(false)
    expect(hubOutcomeIsNews({ status: 'busy' })).toBe(false)
  })
})
